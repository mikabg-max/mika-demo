import type { DataSource } from './datasource.js';
import { PlatformDenied } from './errors.js';
import {
  canCreateRefund,
  canDecide,
  canRevealSsn,
  canSeeAllTeams,
  canViewRefund,
  MAX_REFUND_CENTS,
  maskSsn,
  parseAmountToCents,
  requiredApprovalsFor,
  roleLabel,
  rolesFromGroups,
  type Check,
} from './policy.js';
import type {
  Actor,
  ApprovalRole,
  AuditAction,
  AuditEntry,
  DecisionKind,
  NewAuditEntry,
  RefundRecord,
  RefundView,
} from './types.js';

export { PlatformDenied } from './errors.js';
export * from './types.js';
export { formatCents, pendingApprovals } from './policy.js';

export interface IdentityClaims {
  email?: unknown;
  preferred_username?: unknown;
  name?: unknown;
  groups?: unknown;
}

export type SignInResult = { ok: true; actor: Actor } | { ok: false; email: string; reason: string };

export interface RefundDetail {
  refund: RefundView;
  decide: Check<{ role: ApprovalRole }>;
  canRevealSsn: boolean;
}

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

  async teamsFor(actor: Actor): Promise<string[]> {
    return this.ds.teamsForEmail(actor.email);
  }

  async listRefunds(actor: Actor): Promise<RefundView[]> {
    const teams = await this.ds.teamsForEmail(actor.email);
    const scope = canSeeAllTeams(actor) ? 'all' : teams;
    if (scope !== 'all' && !actor.roles.some((r) => r === 'agent' || r === 'manager')) {
      await this.deny(actor, 'view_list', 'refunds', 'not_permitted', 'Your role cannot list refunds.');
    }
    const rows = await this.ds.listRefunds({ teams: scope });
    const visible = rows.filter((r) => canViewRefund(actor, teams, r));
    await this.audit(this.entry(actor, 'view_list', 'refunds', 'success', `${visible.length} refunds; scope=${scope === 'all' ? 'all teams' : scope.join(',') || 'none'}`));
    return visible.map(toView);
  }

  async getRefund(actor: Actor, id: string): Promise<RefundDetail> {
    const teams = await this.ds.teamsForEmail(actor.email);
    const refund = await this.ds.getRefund(id);
    if (!refund) await this.deny(actor, 'view_refund', `refund:${id}`, 'not_found', 'Refund not found.');
    if (!canViewRefund(actor, teams, refund!)) {
      await this.deny(actor, 'view_refund', `refund:${id}`, 'no_access', "You don't have access to this refund.");
    }
    await this.audit(this.entry(actor, 'view_refund', `refund:${id}`, 'success'));
    return { refund: toView(refund!), decide: canDecide(actor, teams, refund!), canRevealSsn: canRevealSsn(actor).allowed };
  }

  async listCustomersForCreate(actor: Actor): Promise<{ id: string; name: string; email: string }[]> {
    const check = canCreateRefund(actor, await this.ds.teamsForEmail(actor.email));
    if (!check.allowed) return [];
    return (await this.ds.listCustomers()).map(({ id, name, email }) => ({ id, name, email }));
  }

  async createCheck(actor: Actor): Promise<Check<{ team: string }>> {
    return canCreateRefund(actor, await this.ds.teamsForEmail(actor.email));
  }

  async createRefund(actor: Actor, input: { amount: unknown; customerId: unknown; reason: unknown }): Promise<RefundView> {
    const check = canCreateRefund(actor, await this.ds.teamsForEmail(actor.email));
    if (!check.allowed) await this.deny(actor, 'create_refund', 'refunds', check.code, check.reason);
    const team = (check as { team: string }).team;

    const amountCents = parseAmountToCents(input.amount);
    if (amountCents === null || amountCents <= 0) {
      await this.deny(actor, 'create_refund', 'refunds', 'invalid_input', 'Enter a positive amount, like 250 or 250.00.');
    }
    if (amountCents! > MAX_REFUND_CENTS) {
      await this.deny(actor, 'create_refund', 'refunds', 'invalid_input', `Refunds over $${MAX_REFUND_CENTS / 100} can't be created in this tool.`);
    }
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (reason.length < 3 || reason.length > 500) {
      await this.deny(actor, 'create_refund', 'refunds', 'invalid_input', 'Give a reason between 3 and 500 characters.');
    }
    const customerId = typeof input.customerId === 'string' ? input.customerId : '';
    if (!customerId || !(await this.ds.getCustomer(customerId))) {
      await this.deny(actor, 'create_refund', 'refunds', 'invalid_input', 'Choose an existing customer.');
    }

    const requiredApprovals = requiredApprovalsFor(amountCents!);
    const status = requiredApprovals.length === 0 ? 'approved' : 'pending';
    const created = await this.ds.transaction(async (tx) => {
      const r = await tx.createRefund({ team, customerId, amountCents: amountCents!, reason, status, requiredApprovals, createdBy: actor.email });
      await tx.appendAudit(
        this.entry(actor, 'create_refund', `refund:${r.id}`, 'success', `amount_cents=${amountCents}; ${status === 'approved' ? 'auto-approved (<= $500)' : `needs ${requiredApprovals.join('+')}`}`),
      );
      return r;
    });
    return toView(created);
  }

  async decide(actor: Actor, id: string, decision: DecisionKind, comment = ''): Promise<RefundView> {
    if (decision !== 'approve' && decision !== 'reject') {
      await this.deny(actor, 'approve', `refund:${id}`, 'invalid_input', 'Decision must be approve or reject.');
    }
    const teams = await this.ds.teamsForEmail(actor.email);
    let denial: { code: Parameters<Platform['deny']>[3]; reason: string } | null = null;
    const result = await this.ds.transaction(async (tx) => {
      const refund = await tx.getRefund(id, { forUpdate: true });
      if (!refund) {
        denial = { code: 'not_found', reason: 'Refund not found.' };
        return null;
      }
      const check = canDecide(actor, teams, refund);
      if (!check.allowed) {
        denial = { code: check.code, reason: check.reason };
        return null;
      }
      const approvalsLeft = refund.requiredApprovals.filter(
        (r) => r !== check.role && !refund.decisions.some((d) => d.role === r && d.decision === 'approve'),
      );
      const newStatus = decision === 'reject' ? 'rejected' : approvalsLeft.length === 0 ? 'approved' : 'pending';
      const updated = await tx.recordDecision({ refundId: id, decidedBy: actor.email, role: check.role, decision, comment: comment.trim().slice(0, 500), newStatus });
      await tx.appendAudit(
        this.entry(actor, decision, `refund:${id}`, 'success', `as ${check.role}; status=${newStatus}${approvalsLeft.length && decision === 'approve' ? `; still needs ${approvalsLeft.join('+')}` : ''}`),
      );
      return updated;
    });
    if (!result) {
      const d = denial as unknown as { code: Parameters<Platform['deny']>[3]; reason: string };
      await this.deny(actor, d.code === 'self_approval' ? 'self_approval_attempt' : decision, `refund:${id}`, d.code, d.reason);
    }
    return toView(result!);
  }

  async revealSsn(actor: Actor, id: string, reason: unknown): Promise<string> {
    const target = `refund:${id}`;
    const check = canRevealSsn(actor);
    if (!check.allowed) await this.deny(actor, 'reveal_ssn', target, check.code, check.reason);
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (why.length < 5) await this.deny(actor, 'reveal_ssn', target, 'invalid_input', 'Enter a reason (at least 5 characters) to reveal the SSN.');
    const refund = await this.ds.getRefund(id);
    if (!refund) await this.deny(actor, 'reveal_ssn', target, 'not_found', 'Refund not found.');
    await this.audit(this.entry(actor, 'reveal_ssn', `${target}; customer:${refund!.customerId}`, 'success', why.slice(0, 500)));
    return refund!.customerSsn;
  }

  async listAudit(actor: Actor): Promise<AuditEntry[]> {
    if (!actor.roles.includes('compliance')) {
      await this.deny(actor, 'view_audit', 'audit_log', 'not_permitted', 'Only compliance can view the audit log.');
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
