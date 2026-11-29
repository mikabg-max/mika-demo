import type { Actor, ApprovalRole, RefundRecord, Role } from './types.js';
import type { DenialCode } from './errors.js';

export const AUTO_APPROVE_MAX_CENTS = 500_00;
export const MANAGER_ONLY_MAX_CENTS = 5_000_00;
export const MAX_REFUND_CENTS = 25_000_00;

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

export function requiredApprovalsFor(amountCents: number): ApprovalRole[] {
  if (amountCents <= AUTO_APPROVE_MAX_CENTS) return [];
  if (amountCents <= MANAGER_ONLY_MAX_CENTS) return ['manager'];
  return ['manager', 'compliance'];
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

export function canCreateRefund(actor: Actor, actorTeams: string[]): Check<{ team: string }> {
  if (!actor.roles.includes('agent') && !actor.roles.includes('manager')) {
    return { allowed: false, code: 'not_permitted', reason: 'Only agents and managers can create refund requests.' };
  }
  const team = actorTeams[0];
  if (!team) {
    return { allowed: false, code: 'not_permitted', reason: 'You are not a member of any team, so you cannot create refunds.' };
  }
  return { allowed: true, team };
}

export function canRevealSsn(actor: Actor): Check {
  if (!actor.roles.includes('compliance')) {
    return { allowed: false, code: 'not_permitted', reason: 'Only compliance can reveal a customer SSN.' };
  }
  return { allowed: true };
}

export function pendingApprovals(refund: Pick<RefundRecord, 'requiredApprovals' | 'decisions'>): ApprovalRole[] {
  const done = new Set(refund.decisions.filter((d) => d.decision === 'approve').map((d) => d.role));
  return refund.requiredApprovals.filter((r) => !done.has(r));
}

/** Single source of truth for "may this actor approve/reject this refund", used by both UI and writes. */
export function canDecide(actor: Actor, actorTeams: string[], refund: RefundRecord): Check<{ role: ApprovalRole }> {
  if (!canViewRefund(actor, actorTeams, refund)) {
    return { allowed: false, code: 'no_access', reason: "You don't have access to this refund." };
  }
  if (refund.status !== 'pending') {
    return { allowed: false, code: 'already_decided', reason: `This refund is already ${refund.status} and can't change.` };
  }
  if (refund.createdBy === actor.email) {
    return { allowed: false, code: 'self_approval', reason: "You created this request. Self-approval isn't allowed." };
  }
  if (refund.decisions.some((d) => d.decidedBy === actor.email)) {
    return { allowed: false, code: 'already_signed', reason: 'You have already signed off on this refund. Another approver must decide.' };
  }
  const waiting = pendingApprovals(refund);
  const role = waiting.find((r) => actor.roles.includes(r));
  if (!role) {
    const needs = waiting.map((r) => (r === 'manager' ? 'a manager' : 'compliance')).join(' and ');
    const who = actor.roles.includes('agent') && actor.roles.length === 1 ? "Agents can't approve refunds. " : '';
    return { allowed: false, code: 'not_permitted', reason: `${who}This refund is waiting on ${needs}.` };
  }
  return { allowed: true, role };
}

export function maskSsn(ssn: string): string {
  return `***-**-${ssn.slice(-4)}`;
}

export function parseAmountToCents(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const s = String(raw).trim().replace(/[$,\s]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
