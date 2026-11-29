import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DataSource } from '../src/platform/datasource.js';
import { JsonDataSource } from '../src/platform/adapters/json.js';
import { PostgresDataSource } from '../src/platform/adapters/postgres.js';
import { Platform, type Actor } from '../src/platform/index.js';

export const ADAPTERS = ['postgres', 'json'] as const;
export type AdapterKind = (typeof ADAPTERS)[number];

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? 'postgres://refunds:refunds@localhost:5432/refunds';

export async function openTestDataSource(kind: AdapterKind): Promise<DataSource> {
  if (kind === 'postgres') {
    return PostgresDataSource.connect({ connectionString: TEST_DATABASE_URL, schema: `test_${randomBytes(6).toString('hex')}` });
  }
  return JsonDataSource.open(join(mkdtempSync(join(tmpdir(), 'refunds-')), 'data.json'));
}

// Test-only identities. Real users only ever come from Okta.
export const agent: Actor = { email: 'agent.one@example.com', name: 'Agent One', roles: ['agent'] };
export const manager: Actor = { email: 'manager.one@example.com', name: 'Manager One', roles: ['manager'] };
export const otherTeamAgent: Actor = { email: 'agent.two@example.com', name: 'Agent Two', roles: ['agent'] };
export const compliance: Actor = { email: 'compliance.one@example.com', name: 'Compliance One', roles: ['compliance'] };

export const CUSTOMER = { id: 'cus_test', name: 'Test Customer', email: 'test.customer@example.com', ssn: '987-65-4321' };
export const OTHER_CUSTOMER = { id: 'cus_other', name: 'Other Customer', email: 'other.customer@example.com', ssn: '955-11-2222' };

/** Two teams: payments-ops (agent + manager) and card-disputes (second team, tests only). */
export async function setupWorld(kind: AdapterKind): Promise<{ ds: DataSource; platform: Platform }> {
  const ds = await openTestDataSource(kind);
  await ds.createCustomer(CUSTOMER);
  await ds.createCustomer(OTHER_CUSTOMER);
  await ds.addTeamMembership(agent.email, 'payments-ops');
  await ds.addTeamMembership(manager.email, 'payments-ops');
  await ds.addTeamMembership(otherTeamAgent.email, 'card-disputes');
  return { ds, platform: new Platform(ds) };
}

export async function lastAudit(ds: DataSource) {
  const [latest] = await ds.listAudit();
  return latest!;
}

/** Stands in for a customer submitting a refund request; employees never create refunds. */
export async function submitRefund(ds: DataSource, opts: { team?: string; customer?: typeof CUSTOMER; dollars: number; createdBy?: string }) {
  const customer = opts.customer ?? CUSTOMER;
  return ds.createRefund({
    team: opts.team ?? 'payments-ops',
    customerId: customer.id,
    amountCents: Math.round(opts.dollars * 100),
    category: 'Billing error',
    reason: 'I was billed twice this month.',
    status: 'pending',
    createdBy: opts.createdBy ?? customer.email,
  });
}
