import type { Actor, RefundRecord, Role } from './types.js';
import type { DenialCode } from './errors.js';

/** The largest refund each role may approve or reject. */
export const AGENT_MAX_CENTS = 500_00;
export const COMPLIANCE_MAX_CENTS = 5_000_00;
export const DECISION_LIMIT_CENTS: Record<Role, number> = { agent: AGENT_MAX_CENTS, compliance: COMPLIANCE_MAX_CENTS, manager: Infinity };

export const GROUP_ROLE_MAP: Record<string, Role> = {
  'refunds-agent': 'agent',
  'refunds-manager': 'manager',
  'refunds-compliance': 'compliance',
};

export function rolesFromGroups(groups: unknown): Role[] {
  if (!Array.isArray(groups)) return [];
  const roles = new Set<Role>();
  for (const g of groups) {
    const role = typeof g === 'string' ? GROUP_ROLE_MAP[g] : undefined;
    if (role) roles.add(role);
  }
  return (['agent', 'manager', 'compliance'] as const).filter((r) => roles.has(r));
}

export function roleLabel(actor: Pick<Actor, 'roles'>): string {
  return actor.roles.length ? actor.roles.join('+') : 'none';
}

/** Who may approve or reject a refund of this amount. */
export function decidersFor(amountCents: number): Role[] {
  return (['manager', 'compliance', 'agent'] as const).filter((r) => amountCents <= DECISION_LIMIT_CENTS[r]);
}

export function canSeeAllTeams(actor: Actor): boolean {
  return actor.roles.includes('compliance');
}

export function canViewRefund(actor: Actor, actorTeams: string[], refund: Pick<RefundRecord, 'team'>): boolean {
  if (canSeeAllTeams(actor)) return true;
  if (!actor.roles.includes('agent') && !actor.roles.includes('manager')) return false;
  return actorTeams.includes(refund.team);
}

export type Check<T = object> = ({ allowed: true } & T) | { allowed: false; code: DenialCode; reason: string };

export function canRevealSsn(actor: Actor): Check {
  if (!actor.roles.includes('compliance')) {
    return { allowed: false, code: 'not_permitted', reason: 'Only compliance can reveal a customer SSN.' };
  }
  return { allowed: true };
}

/** Single source of truth for "may this actor approve/reject this refund", used by both UI and writes. */
export function canDecide(actor: Actor, actorTeams: string[], refund: RefundRecord): Check<{ role: Role }> {
  if (!canViewRefund(actor, actorTeams, refund)) {
    return { allowed: false, code: 'no_access', reason: "You don't have access to this refund." };
  }
  if (refund.status !== 'pending') {
    return { allowed: false, code: 'already_decided', reason: `This refund is already ${refund.status} and can't change.` };
  }
  if (refund.createdBy === actor.email) {
    return { allowed: false, code: 'self_approval', reason: "You submitted this request yourself. Self-approval isn't allowed." };
  }
  const deciders = decidersFor(refund.amountCents);
  const role = deciders.find((r) => actor.roles.includes(r));
  if (!role) {
    const limit = Math.max(0, ...actor.roles.map((r) => DECISION_LIMIT_CENTS[r]));
    const who = deciders.includes('compliance') ? 'a manager or compliance' : 'a manager';
    return { allowed: false, code: 'not_permitted', reason: `You can approve or reject refunds up to ${formatCents(limit)}. This one needs ${who}.` };
  }
  return { allowed: true, role };
}

export function maskSsn(ssn: string): string {
  return `***-**-${ssn.slice(-4)}`;
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
