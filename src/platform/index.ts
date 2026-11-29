import type { DataSource } from './datasource.js';
import { PlatformDenied, type DenialCode } from './errors.js';
import {
  canDecide,
  canSeeAllTeams,
  canViewRefund,
  canViewTeamRefunds,
  maskSsn,
  roleLabel,
  rolesFromGroups,
  type Check,
} from './policy.js';
import type {
  Actor,
  AuditAction,
  AuditEntry,
  NewAuditEntry,
  RefundRecord,
  RefundView,
  Role,
} from './types.js';
import { isDecisionKind } from './types.js';

export { PlatformDenied } from './errors.js';
export * from './types.js';
export { AGENT_MAX_CENTS, COMPLIANCE_MAX_CENTS, ROLE_LABEL, decidersFor, describeDeciders, describeDecisionLimits, formatCents } from './policy.js';

export interface IdentityClaims {
  email?: unknown;
  preferred_username?: unknown;
  name?: unknown;
  groups?: unknown;
}

export type SignInResult = { ok: true; actor: Actor } | { ok: false; email: string; reason: string };

/** A list row, plus whether the signed-in user may approve or reject it right now. */
export type RefundRow = RefundView & { decidable: boolean };

/** The refunds an actor may see, and the team scope they were drawn from. */
export interface RefundList {
  refunds: RefundRow[];
  scope: string[] | 'all';
}

export interface RefundDetail {
  refund: RefundView;
  decide: Check<{ role: Role }>;
}

type DecisionResult = { ok: true; refund: RefundRecord } | { ok: false; code: DenialCode; reason: string };

function toView(r: RefundRecord): RefundView {
  const { customerSsn, ...rest } = r;
  return { ...rest, customerSsnMasked: maskSsn(customerSsn), decisions: r.decisions.map((d) => ({ ...d })) };
}

/**
 * The control layer. Routes and adapters never talk to each other directly:
 * every read and write goes through here, which applies identity, row access,
 * column masking, business rules and audit. Anything not explicitly allowed is denied.
 */
export class Platform {
  constructor(private readonly ds: DataSource) {}

  async signIn(claims: IdentityClaims): Promise<SignInResult> {
    const rawEmail = typeof claims.email === 'string' ? claims.email : typeof claims.preferred_username === 'string' ? claims.preferred_username : '';
    const email = rawEmail.trim().toLowerCase();
    const roles = rolesFromGroups(claims.groups);
    if (!email) {
      await this.audit({ actorEmail: 'unknown', actorRole: 'none', action: 'sign_in', target: 'app', result: 'denied', reason: 'ID token has no email claim' });
      return { ok: false, email: 'unknown', reason: 'Your Okta account has no email address.' };
    }
    if (roles.length === 0) {
      const reason = 'Not in any refunds- group';
      await this.audit({ actorEmail: email, actorRole: 'none', action: 'sign_in', target: 'app', result: 'denied', reason });
      return { ok: false, email, reason: "You're signed in to Okta, but you aren't in any refunds group, so you can't use this app." };
    }
    const actor: Actor = { email, name: typeof claims.name === 'string' ? claims.name : email, roles };
    await this.audit({ actorEmail: email, actorRole: roleLabel(actor), action: 'sign_in', target: 'app', result: 'success', reason: '' });
    return { ok: true, actor };
  }

  async recordSignOut(actor: Actor): Promise<void> {
    await this.audit(this.entry(actor, 'sign_out', 'app', 'success'));
  }

  async recordAccessDenied(actor: Actor | null, target: string, reason: string): Promise<void> {
    await this.audit({
      actorEmail: actor?.email ?? 'anonymous',
      actorRole: actor ? roleLabel(actor) : 'none',
      action: 'access_denied',
      target,
      result: 'denied',
      reason,
    });
  }

  async listRefunds(actor: Actor): Promise<RefundList> {
    const teams = await this.ds.teamsForEmail(actor.email);
    const scope = canSeeAllTeams(actor) ? 'all' : teams;
    if (scope !== 'all' && !canViewTeamRefunds(actor)) {
      await this.deny(actor, 'view_list', 'refunds', 'not_permitted', 'Your role cannot list refunds.');
    }
    const rows = await this.ds.listRefunds({ teams: scope });
    const visible = rows.filter((r) => canViewRefund(actor, teams, r));
    await this.audit(this.entry(actor, 'view_list', 'refunds', 'success', `${visible.length} refunds; scope=${scope === 'all' ? 'all teams' : scope.join(',') || 'none'}`));
    return { refunds: visible.map((r) => ({ ...toView(r), decidable: canDecide(actor, teams, r).allowed })), scope };
  }

  async getRefund(actor: Actor, id: string): Promise<RefundDetail> {
    const teams = await this.ds.teamsForEmail(actor.email);
    const refund = await this.ds.getRefund(id);
    if (!refund) return this.deny(actor, 'view_refund', `refund:${id}`, 'not_found', 'Refund not found.');
    if (!canViewRefund(actor, teams, refund)) {
      return this.deny(actor, 'view_refund', `refund:${id}`, 'no_access', "You don't have access to this refund.");
    }
    await this.audit(this.entry(actor, 'view_refund', `refund:${id}`, 'success'));
    return { refund: toView(refund), decide: canDecide(actor, teams, refund) };
  }

  async decide(actor: Actor, id: string, decision: string, comment = ''): Promise<RefundView> {
    if (!isDecisionKind(decision)) {
      return this.deny(actor, 'approve', `refund:${id}`, 'invalid_input', 'Decision must be approve or reject.');
    }
    const teams = await this.ds.teamsForEmail(actor.email);
    const result = await this.ds.transaction(async (tx): Promise<DecisionResult> => {
      const refund = await tx.getRefund(id, { forUpdate: true });
      if (!refund) return { ok: false, code: 'not_found', reason: 'Refund not found.' };
      const check = canDecide(actor, teams, refund);
      if (!check.allowed) return { ok: false, code: check.code, reason: check.reason };
      const newStatus = decision === 'reject' ? 'rejected' : 'approved';
      const updated = await tx.recordDecision({ refundId: id, decidedBy: actor.email, role: check.role, decision, comment: comment.trim().slice(0, 500), newStatus });
      await tx.appendAudit(this.entry(actor, decision, `refund:${id}`, 'success', `as ${check.role}; status=${newStatus}`));
      return { ok: true, refund: updated };
    });
    if (!result.ok) {
      return this.deny(actor, result.code === 'self_approval' ? 'self_approval_attempt' : decision, `refund:${id}`, result.code, result.reason);
    }
    return toView(result.refund);
  }

  async listAudit(actor: Actor): Promise<AuditEntry[]> {
    if (actor.roles.length === 0) {
      await this.deny(actor, 'view_audit', 'audit_log', 'not_permitted', 'You need a refunds role to view the audit log.');
    }
    await this.audit(this.entry(actor, 'view_audit', 'audit_log', 'success'));
    return this.ds.listAudit();
  }

  private entry(actor: Actor, action: AuditAction, target: string, result: 'success' | 'denied', reason = ''): NewAuditEntry {
    return { actorEmail: actor.email, actorRole: roleLabel(actor), action, target, result, reason };
  }

  private async audit(e: NewAuditEntry): Promise<void> {
    await this.ds.transaction((tx) => tx.appendAudit(e));
  }

  private async deny(actor: Actor, action: AuditAction, target: string, code: PlatformDenied['code'], reason: string): Promise<never> {
    await this.audit(this.entry(actor, action, target, 'denied', reason));
    throw new PlatformDenied(code, reason);
  }
}
