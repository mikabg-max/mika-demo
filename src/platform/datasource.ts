import type {
  AuditEntry,
  CustomerRecord,
  NewAuditEntry,
  NewDecision,
  NewRefund,
  RefundRecord,
} from './types.js';

/**
 * Storage port. Adapters only store and load; every access rule lives in
 * Platform so swapping adapters never weakens a rule. Adapters still keep
 * integrity guards (decided refunds are final, audit is append-only) as a
 * second line of defence.
 */
export interface DataSource {
  listRefunds(query: { teams: string[] | 'all' }): Promise<RefundRecord[]>;
  getRefund(id: string, opts?: { forUpdate?: boolean }): Promise<RefundRecord | null>;
  createRefund(refund: NewRefund): Promise<RefundRecord>;
  recordDecision(decision: NewDecision): Promise<RefundRecord>;
  appendAudit(entry: NewAuditEntry): Promise<AuditEntry>;
  listAudit(): Promise<AuditEntry[]>;

  listCustomers(): Promise<CustomerRecord[]>;
  getCustomer(id: string): Promise<CustomerRecord | null>;
  createCustomer(customer: CustomerRecord): Promise<CustomerRecord>;
  teamsForEmail(email: string): Promise<string[]>;
  addTeamMembership(email: string, team: string): Promise<void>;

  hasSeedData(): Promise<boolean>;
  markSeeded(): Promise<void>;

  /** Runs fn atomically: all writes made through `tx` commit together or not at all. */
  transaction<T>(fn: (tx: DataSource) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export class IntegrityError extends Error {}
