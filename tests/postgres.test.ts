import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PostgresDataSource } from '../src/platform/adapters/postgres.js';
import { agent, CUSTOMER, manager, setupWorld, submitRefund } from './helpers.js';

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
