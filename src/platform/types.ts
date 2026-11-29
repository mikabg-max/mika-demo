export type Role = 'agent' | 'manager' | 'compliance';
export const REFUND_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const isRefundStatus = (x: unknown): x is RefundStatus => (REFUND_STATUSES as readonly unknown[]).includes(x);

export const DECISION_KINDS = ['approve', 'reject'] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];
export const isDecisionKind = (x: unknown): x is DecisionKind => (DECISION_KINDS as readonly unknown[]).includes(x);

export interface Actor {
  email: string;
  name: string;
  roles: Role[];
}

export interface CustomerRecord {
  id: string;
  name: string;
  email: string;
  ssn: string;
}

export interface DecisionRecord {
  refundId: string;
  decidedBy: string;
  role: Role;
  decision: DecisionKind;
  comment: string;
  decidedAt: string;
}

export interface RefundRecord {
  id: string;
  team: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerSsn: string;
  amountCents: number;
  category: RefundCategory;
  /** The customer's own short explanation of why they want the refund. */
  reason: string;
  status: RefundStatus;
  /** Email of the customer who submitted the request. Employees never create refunds. */
  createdBy: string;
  createdAt: string;
  decisions: DecisionRecord[];
}

export const REFUND_CATEGORIES = [
  'Duplicate charge',
  'Unauthorized transaction',
  'Failed transfer',
  'Subscription cancellation',
  'Fee dispute',
  'Billing error',
  'Service outage',
] as const;
export type RefundCategory = (typeof REFUND_CATEGORIES)[number];

export interface NewRefund {
  team: string;
  customerId: string;
  amountCents: number;
  category: RefundCategory;
  reason: string;
  status: RefundStatus;
  createdBy: string;
}

export interface NewDecision {
  refundId: string;
  decidedBy: string;
  role: Role;
  decision: DecisionKind;
  comment: string;
  newStatus: Exclude<RefundStatus, 'pending'>;
}

export type AuditAction =
  | 'sign_in'
  | 'sign_out'
  | 'access_denied'
  | 'view_list'
  | 'view_refund'
  | 'approve'
  | 'reject'
  | 'self_approval_attempt'
  | 'view_audit'
  | 'seed';

export type AuditResult = 'success' | 'denied';

export interface NewAuditEntry {
  actorEmail: string;
  actorRole: string;
  action: AuditAction;
  target: string;
  result: AuditResult;
  reason: string;
}

export interface AuditEntry extends NewAuditEntry {
  id: number;
  at: string;
}

/** A refund as the platform exposes it: the SSN is always masked. */
export interface RefundView extends Omit<RefundRecord, 'customerSsn'> {
  customerSsnMasked: string;
}
