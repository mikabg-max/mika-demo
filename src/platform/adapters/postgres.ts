import pg from 'pg';
import type { DataSource } from '../datasource.js';
import type {
  AuditEntry,
  CustomerRecord,
  DecisionRecord,
  NewAuditEntry,
  NewDecision,
  NewRefund,
  RefundRecord,
} from '../types.js';
import { SCHEMA_SQL } from './schema.js';

type Queryable = pg.Pool | pg.PoolClient;

const REFUND_SELECT = `
  SELECT r.id::text, r.team, r.customer_id, c.name AS customer_name, c.email AS customer_email, c.ssn AS customer_ssn,
         r.amount_cents, r.category, r.reason, r.status, r.created_by, r.created_at
  FROM refunds r JOIN customers c ON c.id = r.customer_id`;

function iso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

export class PostgresDataSource implements DataSource {
  private constructor(
    private readonly pool: pg.Pool,
    private readonly client: pg.PoolClient | null,
  ) {}

  static async connect(opts: { connectionString: string; schema?: string }): Promise<PostgresDataSource> {
    const schema = opts.schema ?? 'public';
    if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`invalid schema name: ${schema}`);
    const pool = new pg.Pool({ connectionString: opts.connectionString, options: `-c search_path=${schema}`, max: 10 });
    const client = await pool.connect();
    let unlockErr: Error | undefined;
    try {
      await client.query('SELECT pg_advisory_lock(727001)');
      await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      await client.query(SCHEMA_SQL);
    } finally {
      await client.query('SELECT pg_advisory_unlock(727001)').catch((e: Error) => {
        unlockErr = e;
      });
      // Passing an error makes the pool destroy the client instead of reusing it (it may still hold the lock).
      client.release(unlockErr);
    }
    return new PostgresDataSource(pool, null);
  }

  /** Test-only escape hatch so tests can prove the database itself rejects tampering. */
  rawQuery(sql: string, params: unknown[] = []): Promise<pg.QueryResult> {
    return this.q.query(sql, params);
  }

  private get q(): Queryable {
    return this.client ?? this.pool;
  }

  private async decisionsFor(ids: string[]): Promise<Map<string, DecisionRecord[]>> {
    const map = new Map<string, DecisionRecord[]>();
    if (ids.length === 0) return map;
    const { rows } = await this.q.query(
      `SELECT refund_id::text, decided_by, role, decision, comment, decided_at FROM decisions WHERE refund_id = ANY($1::bigint[]) ORDER BY id`,
      [ids],
    );
    for (const row of rows) {
      const list = map.get(row.refund_id) ?? [];
      list.push({ refundId: row.refund_id, decidedBy: row.decided_by, role: row.role, decision: row.decision, comment: row.comment, decidedAt: iso(row.decided_at) });
      map.set(row.refund_id, list);
    }
    return map;
  }

  private async hydrate(rows: Record<string, unknown>[]): Promise<RefundRecord[]> {
    const decisions = await this.decisionsFor(rows.map((r) => String(r.id)));
    return rows.map((r) => ({
      id: String(r.id),
      team: String(r.team),
      customerId: String(r.customer_id),
      customerName: String(r.customer_name),
      customerEmail: String(r.customer_email),
      customerSsn: String(r.customer_ssn),
      amountCents: Number(r.amount_cents),
      category: r.category as RefundRecord['category'],
      reason: String(r.reason),
      status: r.status as RefundRecord['status'],
      createdBy: String(r.created_by),
      createdAt: iso(r.created_at),
      decisions: decisions.get(String(r.id)) ?? [],
    }));
  }

  async listRefunds(query: { teams: string[] | 'all' }): Promise<RefundRecord[]> {
    const { rows } =
      query.teams === 'all'
        ? await this.q.query(`${REFUND_SELECT} ORDER BY r.id DESC`)
        : await this.q.query(`${REFUND_SELECT} WHERE r.team = ANY($1::text[]) ORDER BY r.id DESC`, [query.teams]);
    return this.hydrate(rows);
  }

  async getRefund(id: string, opts?: { forUpdate?: boolean }): Promise<RefundRecord | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await this.q.query(`${REFUND_SELECT} WHERE r.id = $1${opts?.forUpdate ? ' FOR UPDATE OF r' : ''}`, [id]);
    const [r] = await this.hydrate(rows);
    return r ?? null;
  }

  async createRefund(n: NewRefund): Promise<RefundRecord> {
    const { rows } = await this.q.query(
      `INSERT INTO refunds (team, customer_id, amount_cents, category, reason, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text`,
      [n.team, n.customerId, n.amountCents, n.category, n.reason, n.status, n.createdBy],
    );
    return (await this.getRefund(rows[0].id))!;
  }

  async recordDecision(d: NewDecision): Promise<RefundRecord> {
    if (!this.client) return this.transaction((tx) => tx.recordDecision(d));
    await this.q.query(`INSERT INTO decisions (refund_id, decided_by, role, decision, comment) VALUES ($1, $2, $3, $4, $5)`, [
      d.refundId,
      d.decidedBy,
      d.role,
      d.decision,
      d.comment,
    ]);
    await this.q.query(`UPDATE refunds SET status = $2 WHERE id = $1`, [d.refundId, d.newStatus]);
    return (await this.getRefund(d.refundId))!;
  }

  async appendAudit(e: NewAuditEntry): Promise<AuditEntry> {
    const { rows } = await this.q.query(
      `INSERT INTO audit_log (actor_email, actor_role, action, target, result, reason) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, at`,
      [e.actorEmail, e.actorRole, e.action, e.target, e.result, e.reason],
    );
    return { ...e, id: Number(rows[0].id), at: iso(rows[0].at) };
  }

  async listAudit(): Promise<AuditEntry[]> {
    const { rows } = await this.q.query(`SELECT * FROM audit_log ORDER BY id DESC`);
    return rows.map((r) => ({
      id: Number(r.id),
      at: iso(r.at),
      actorEmail: r.actor_email,
      actorRole: r.actor_role,
      action: r.action,
      target: r.target,
      result: r.result,
      reason: r.reason,
    }));
  }

  async listCustomers(): Promise<CustomerRecord[]> {
    const { rows } = await this.q.query(`SELECT id, name, email, ssn FROM customers ORDER BY name`);
    return rows;
  }

  async getCustomer(id: string): Promise<CustomerRecord | null> {
    const { rows } = await this.q.query(`SELECT id, name, email, ssn FROM customers WHERE id = $1`, [id]);
    return rows[0] ?? null;
  }

  async createCustomer(c: CustomerRecord): Promise<CustomerRecord> {
    await this.q.query(`INSERT INTO customers (id, name, email, ssn) VALUES ($1, $2, $3, $4)`, [c.id, c.name, c.email, c.ssn]);
    return { ...c };
  }

  async teamsForEmail(email: string): Promise<string[]> {
    const { rows } = await this.q.query(`SELECT team FROM team_memberships WHERE email = $1`, [email.toLowerCase()]);
    return rows.map((r) => r.team);
  }

  async addTeamMembership(email: string, team: string): Promise<void> {
    await this.q.query(`INSERT INTO team_memberships (email, team) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET team = EXCLUDED.team`, [
      email.toLowerCase(),
      team,
    ]);
  }

  async hasSeedData(): Promise<boolean> {
    const { rows } = await this.q.query(`SELECT 1 FROM platform_meta WHERE key = 'seeded'`);
    return rows.length > 0;
  }

  async markSeeded(): Promise<void> {
    await this.q.query(`INSERT INTO platform_meta (key, value) VALUES ('seeded', now()::text) ON CONFLICT (key) DO NOTHING`);
  }

  async transaction<T>(fn: (tx: DataSource) => Promise<T>): Promise<T> {
    if (this.client) return fn(this);
    const client = await this.pool.connect();
    let rollbackErr: Error | undefined;
    try {
      await client.query('BEGIN');
      const result = await fn(new PostgresDataSource(this.pool, client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch((e: Error) => {
        rollbackErr = e;
      });
      throw err;
    } finally {
      // Passing an error makes the pool destroy the client instead of reusing it mid-transaction.
      client.release(rollbackErr);
    }
  }

  async close(): Promise<void> {
    if (!this.client) await this.pool.end();
  }
}
