import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { IntegrityError, type DataSource } from '../datasource.js';
import { REFUND_CATEGORIES } from '../types.js';
import type {
  AuditEntry,
  CustomerRecord,
  DecisionRecord,
  NewAuditEntry,
  NewDecision,
  NewRefund,
  RefundRecord,
} from '../types.js';

interface StoredRefund extends Omit<RefundRecord, 'customerName' | 'customerEmail' | 'customerSsn' | 'decisions'> {}

interface State {
  seq: { refund: number; audit: number };
  meta: Record<string, string>;
  customers: CustomerRecord[];
  teamMemberships: { email: string; team: string }[];
  refunds: StoredRefund[];
  decisions: DecisionRecord[];
  audit: AuditEntry[];
}

const emptyState = (): State => ({
  seq: { refund: 1000, audit: 0 },
  meta: {},
  customers: [],
  teamMemberships: [],
  refunds: [],
  decisions: [],
  audit: [],
});

/** Holds the committed state, serialises transactions and persists atomically (write temp file + rename). */
class JsonStore {
  private lock: Promise<void> = Promise.resolve();
  constructor(
    readonly file: string,
    public state: State,
  ) {}

  async run<T>(fn: (draft: State) => Promise<T>): Promise<T> {
    const prev = this.lock;
    let release!: () => void;
    this.lock = new Promise((r) => (release = r));
    await prev;
    try {
      const draft = structuredClone(this.state);
      const result = await fn(draft);
      await this.persist(draft);
      this.state = draft;
      return result;
    } finally {
      release();
    }
  }

  private async persist(state: State): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(state, null, 2));
    await rename(tmp, this.file);
  }
}

export class JsonDataSource implements DataSource {
  private constructor(
    private readonly store: JsonStore,
    private readonly draft: State | null,
  ) {}

  static async open(file: string): Promise<JsonDataSource> {
    let state = emptyState();
    try {
      state = { ...emptyState(), ...JSON.parse(await readFile(file, 'utf8')) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    return new JsonDataSource(new JsonStore(file, state), null);
  }

  private get s(): State {
    return this.draft ?? this.store.state;
  }

  private write<T>(fn: (tx: JsonDataSource, s: State) => T | Promise<T>): Promise<T> {
    if (this.draft) return Promise.resolve(fn(this, this.draft));
    return this.store.run(async (draft) => fn(new JsonDataSource(this.store, draft), draft));
  }

  private hydrate(r: StoredRefund, s: State): RefundRecord {
    const c = s.customers.find((x) => x.id === r.customerId);
    if (!c) throw new IntegrityError(`refund ${r.id} references missing customer ${r.customerId}`);
    return structuredClone({
      ...r,
      customerName: c.name,
      customerEmail: c.email,
      customerSsn: c.ssn,
      decisions: s.decisions.filter((d) => d.refundId === r.id),
    });
  }

  async listRefunds(query: { teams: string[] | 'all' }): Promise<RefundRecord[]> {
    const s = this.s;
    return s.refunds
      .filter((r) => query.teams === 'all' || query.teams.includes(r.team))
      .sort((a, b) => Number(b.id) - Number(a.id))
      .map((r) => this.hydrate(r, s));
  }

  async getRefund(id: string): Promise<RefundRecord | null> {
    const s = this.s;
    const r = s.refunds.find((x) => x.id === id);
    return r ? this.hydrate(r, s) : null;
  }

  createRefund(n: NewRefund): Promise<RefundRecord> {
    return this.write((tx, s) => {
      if (!s.customers.some((c) => c.id === n.customerId)) throw new IntegrityError('unknown customer');
      if (n.amountCents <= 0 || n.amountCents > 2_500_000) throw new IntegrityError('amount out of range');
      if (!REFUND_CATEGORIES.includes(n.category)) throw new IntegrityError('unknown refund category');
      s.seq.refund += 1;
      const r: StoredRefund = { ...n, createdBy: n.createdBy.toLowerCase(), id: String(s.seq.refund), createdAt: new Date().toISOString() };
      s.refunds.push(r);
      return tx.hydrate(r, s);
    });
  }

  recordDecision(d: NewDecision): Promise<RefundRecord> {
    return this.write((tx, s) => {
      const r = s.refunds.find((x) => x.id === d.refundId);
      if (!r) throw new IntegrityError('unknown refund');
      if (r.status !== 'pending') throw new IntegrityError(`refund ${r.id} is already ${r.status} and cannot change`);
      if (r.createdBy === d.decidedBy) throw new IntegrityError('self-approval is not allowed');
      if (d.role === 'agent' && r.amountCents > 50_000) throw new IntegrityError('agents can only decide refunds up to $500');
      if (d.role === 'compliance' && r.amountCents > 500_000) throw new IntegrityError('compliance can only decide refunds up to $5,000');
      if (s.decisions.some((x) => x.refundId === d.refundId)) throw new IntegrityError('duplicate decision');
      s.decisions.push({ refundId: d.refundId, decidedBy: d.decidedBy, role: d.role, decision: d.decision, comment: d.comment, decidedAt: new Date().toISOString() });
      r.status = d.newStatus;
      return tx.hydrate(r, s);
    });
  }

  appendAudit(e: NewAuditEntry): Promise<AuditEntry> {
    return this.write((_tx, s) => {
      s.seq.audit += 1;
      const entry: AuditEntry = { ...e, id: s.seq.audit, at: new Date().toISOString() };
      s.audit.push(entry);
      return structuredClone(entry);
    });
  }

  async listAudit(): Promise<AuditEntry[]> {
    return structuredClone([...this.s.audit].reverse());
  }

  async listCustomers(): Promise<CustomerRecord[]> {
    return structuredClone([...this.s.customers].sort((a, b) => a.name.localeCompare(b.name)));
  }

  async getCustomer(id: string): Promise<CustomerRecord | null> {
    const c = this.s.customers.find((x) => x.id === id);
    return c ? structuredClone(c) : null;
  }

  createCustomer(c: CustomerRecord): Promise<CustomerRecord> {
    return this.write((_tx, s) => {
      if (s.customers.some((x) => x.id === c.id)) throw new IntegrityError('duplicate customer');
      if (!/^\d{3}-\d{2}-\d{4}$/.test(c.ssn)) throw new IntegrityError('invalid ssn');
      s.customers.push({ ...c });
      return { ...c };
    });
  }

  async teamsForEmail(email: string): Promise<string[]> {
    const e = email.toLowerCase();
    return this.s.teamMemberships.filter((m) => m.email === e).map((m) => m.team);
  }

  addTeamMembership(email: string, team: string): Promise<void> {
    return this.write((_tx, s) => {
      const e = email.toLowerCase();
      s.teamMemberships = s.teamMemberships.filter((m) => m.email !== e);
      s.teamMemberships.push({ email: e, team });
    });
  }

  async hasSeedData(): Promise<boolean> {
    return 'seeded' in this.s.meta;
  }

  markSeeded(): Promise<void> {
    return this.write((_tx, s) => {
      s.meta.seeded ??= new Date().toISOString();
    });
  }

  transaction<T>(fn: (tx: DataSource) => Promise<T>): Promise<T> {
    if (this.draft) return fn(this);
    return this.store.run((draft) => fn(new JsonDataSource(this.store, draft)));
  }

  async close(): Promise<void> {}
}
