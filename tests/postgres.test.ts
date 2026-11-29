import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PostgresDataSource } from '../src/platform/adapters/postgres.js';
import { agent, CUSTOMER, manager, openTestDataSource, setupWorld, submitRefund, TEST_DATABASE_URL } from './helpers.js';

describe('postgres integrity guards', () => {
  let ds: PostgresDataSource;
  let refundId: string;

  beforeAll(async () => {
    const world = await setupWorld('postgres');
    ds = world.ds as PostgresDataSource;
    await world.platform.signIn({ email: 'someone@example.com', groups: [] });
    const r = await submitRefund(ds, { dollars: 800 });
    refundId = r.id;
  });
  afterAll(async () => {
    await ds.close();
  });

  it('rejects UPDATE on audit_log', async () => {
    await expect(ds.rawQuery(`UPDATE audit_log SET reason = 'tampered'`)).rejects.toThrow(/append-only/);
  });

  it('rejects DELETE on audit_log', async () => {
    await expect(ds.rawQuery(`DELETE FROM audit_log`)).rejects.toThrow(/append-only/);
  });

  it('rejects TRUNCATE on audit_log', async () => {
    await expect(ds.rawQuery(`TRUNCATE audit_log`)).rejects.toThrow(/append-only/);
  });

  it('rejects self-approval, non-manager decisions over $500 and changes to decided refunds at the database level', async () => {
    await expect(
      ds.rawQuery(`INSERT INTO decisions (refund_id, decided_by, role, decision) VALUES ($1, $2, 'manager', 'approve')`, [refundId, CUSTOMER.email]),
    ).rejects.toThrow(/self-approval/);
    await expect(
      ds.rawQuery(`INSERT INTO decisions (refund_id, decided_by, role, decision) VALUES ($1, $2, 'agent', 'approve')`, [refundId, agent.email]),
    ).rejects.toThrow(/up to \$500/);
    await ds.rawQuery(`INSERT INTO decisions (refund_id, decided_by, role, decision) VALUES ($1, $2, 'manager', 'approve')`, [refundId, manager.email]);
    await ds.rawQuery(`UPDATE refunds SET status = 'approved' WHERE id = $1`, [refundId]);
    await expect(ds.rawQuery(`UPDATE refunds SET status = 'rejected' WHERE id = $1`, [refundId])).rejects.toThrow(/already approved/);
    await expect(ds.rawQuery(`DELETE FROM decisions`)).rejects.toThrow(/immutable/);
  });
  it('rejects unknown categories and edits to the customer explanation', async () => {
    await expect(ds.rawQuery(`UPDATE refunds SET category = 'Other' WHERE id = $1`, [refundId])).rejects.toThrow();
    await expect(ds.rawQuery(`UPDATE refunds SET reason = 'edited' WHERE id = $1`, [refundId])).rejects.toThrow();
  });
});

/** Makes the next client handed out by `pool` reject `failingSql` without sending it to the server. */
function failNextQuery(pool: pg.Pool, failingSql: string) {
  const realConnect = pool.connect.bind(pool) as () => Promise<pg.PoolClient>;
  return vi.spyOn(pool, 'connect').mockImplementationOnce((async () => {
    const client = await realConnect();
    const realQuery = client.query.bind(client) as (...args: unknown[]) => Promise<pg.QueryResult>;
    client.query = ((sql: unknown, ...rest: unknown[]) =>
      sql === failingSql ? Promise.reject(new Error(`${failingSql} failed`)) : realQuery(sql, ...rest)) as typeof client.query;
    return client;
  }) as typeof pool.connect);
}

const poolOf = (ds: PostgresDataSource) => (ds as unknown as { pool: pg.Pool }).pool;

describe('postgres connection hygiene', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('destroys the client instead of pooling it when ROLLBACK fails, and rethrows the original error', async () => {
    const ds = (await openTestDataSource('postgres')) as PostgresDataSource;
    try {
      const pool = poolOf(ds);
      failNextQuery(pool, 'ROLLBACK');
      await expect(ds.transaction((tx) => (tx as PostgresDataSource).rawQuery('SELECT 1/0'))).rejects.toThrow(/division by zero/);
      expect(pool.totalCount).toBe(0);
      await expect(ds.rawQuery('SELECT 1 AS ok')).resolves.toMatchObject({ rows: [{ ok: 1 }] });
    } finally {
      await ds.close();
    }
  });

  it('destroys the bootstrap client instead of pooling it when the advisory unlock fails', async () => {
    let pool: pg.Pool | undefined;
    const realConnect = pg.Pool.prototype.connect;
    vi.spyOn(pg.Pool.prototype, 'connect').mockImplementationOnce(function (this: pg.Pool) {
      pool = this;
      vi.mocked(pg.Pool.prototype.connect).mockRestore();
      failNextQuery(this, 'SELECT pg_advisory_unlock(727001)');
      return this.connect();
    } as typeof realConnect);
    const ds = await PostgresDataSource.connect({ connectionString: TEST_DATABASE_URL, schema: `test_${randomBytes(6).toString('hex')}` });
    try {
      expect(pool).toBeDefined();
      expect(pool!.totalCount).toBe(0);
    } finally {
      await ds.close();
    }
  });
});
