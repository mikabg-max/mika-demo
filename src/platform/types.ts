export type Role = 'agent' | 'manager' | 'compliance';
export type ApprovalRole = 'manager' | 'compliance';
export type RefundStatus = 'pending' | 'approved' | 'rejected';
export type DecisionKind = 'approve' | 'reject';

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
  role: ApprovalRole;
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
  reason: string;
  status: RefundStatus;
  requiredApprovals: ApprovalRole[];
  createdBy: string;
  createdAt: string;
  decisions: DecisionRecord[];
}

export interface NewRefund {
  team: string;
  customerId: string;
  amountCents: number;
  reason: string;
  status: RefundStatus;
  requiredApprovals: ApprovalRole[];
  createdBy: string;
}

export interface NewDecision {
  refundId: string;
  decidedBy: string;
  role: ApprovalRole;
  decision: DecisionKind;
  comment: string;
  newStatus: RefundStatus;
}

export type AuditAction =
  | 'sign_in'
  | 'sign_out'
  | 'access_denied'
  | 'view_list'
  | 'view_refund'
  | 'create_refund'
  | 'approve'
  | 'reject'
  | 'self_approval_attempt'
  | 'reveal_ssn'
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
