import type { DataSource } from './datasource.js';
import type { CustomerRecord, RefundCategory } from './types.js';

export const SEED_TEAM = 'payments-ops';

// Fictional customers only: @example.com addresses and SSNs in the never-issued 900-999 range.
export const SEED_CUSTOMERS: CustomerRecord[] = [
  { id: 'cus_ava', name: 'Ava Thompson', email: 'ava.thompson@example.com', ssn: '901-23-4567' },
  { id: 'cus_ben', name: 'Ben Okafor', email: 'ben.okafor@example.com', ssn: '912-34-5678' },
  { id: 'cus_chloe', name: 'Chloe Martin', email: 'chloe.martin@example.com', ssn: '923-45-6789' },
  { id: 'cus_diego', name: 'Diego Ramirez', email: 'diego.ramirez@example.com', ssn: '934-56-7890' },
  { id: 'cus_emma', name: 'Emma Novak', email: 'emma.novak@example.com', ssn: '945-67-8901' },
  { id: 'cus_farah', name: 'Farah Haddad', email: 'farah.haddad@example.com', ssn: '956-78-9012' },
  { id: 'cus_gus', name: 'Gus Lindqvist', email: 'gus.lindqvist@example.com', ssn: '967-89-0123' },
  { id: 'cus_hana', name: 'Hana Sato', email: 'hana.sato@example.com', ssn: '978-90-1234' },
];

// Customer-submitted requests: a category plus the customer's own short explanation.
const SEED_REFUNDS: [customerId: string, amountCents: number, category: RefundCategory, reason: string][] = [
  ['cus_ava', 4_999, 'Duplicate charge', 'I was charged twice for my Plus plan this month.'],
  ['cus_ben', 12_000, 'Fee dispute', 'I got an overdraft fee even though my paycheck had already cleared.'],
  ['cus_chloe', 32_500, 'Subscription cancellation', 'I cancelled Premium during the free trial but was still billed.'],
  ['cus_diego', 49_900, 'Duplicate charge', 'My card was charged twice at checkout for one purchase.'],
  ['cus_emma', 65_000, 'Failed transfer', 'My rent transfer failed, but the money still left my account.'],
  ['cus_farah', 89_000, 'Fee dispute', 'I was charged an international wire fee on a domestic transfer.'],
  ['cus_gus', 1_250_00, 'Unauthorized transaction', "I don't recognize three card payments made abroad last weekend."],
  ['cus_hana', 2_400_00, 'Billing error', "We were billed for the Business tier, but we're on Standard."],
  ['cus_ava', 4_750_00, 'Failed transfer', 'A bill payment bounced back but never returned to my balance.'],
  ['cus_ben', 5_200_00, 'Unauthorized transaction', "Someone got into my account and sent money to a payee I've never used."],
  ['cus_chloe', 7_800_00, 'Service outage', 'Your outage blocked my payroll run and I paid late penalties to cover it.'],
  ['cus_diego', 12_000_00, 'Failed transfer', 'My home deposit was sent to the wrong account during the outage window.'],
];

export interface SeedUsers {
  agentEmail: string;
  managerEmail: string;
}

/** Idempotent demo seed. Refuses to run twice; prod refuses to start if this has ever run. */
export async function seedDemoData(ds: DataSource, users: SeedUsers): Promise<{ created: number } | { skipped: true }> {
  const agent = users.agentEmail.trim().toLowerCase();
  const manager = users.managerEmail.trim().toLowerCase();
  if (!agent || !manager) throw new Error('AGENT_EMAIL and MANAGER_EMAIL are required to seed');
  if (await ds.hasSeedData()) return { skipped: true };

  return ds.transaction(async (tx) => {
    for (const c of SEED_CUSTOMERS) await tx.createCustomer(c);
    await tx.addTeamMembership(agent, SEED_TEAM);
    await tx.addTeamMembership(manager, SEED_TEAM);
    for (const [customerId, amountCents, category, reason] of SEED_REFUNDS) {
      const customer = SEED_CUSTOMERS.find((c) => c.id === customerId)!;
      const r = await tx.createRefund({ team: SEED_TEAM, customerId, amountCents, category, reason, status: 'pending', createdBy: customer.email });
      await tx.appendAudit({ actorEmail: 'system:seed', actorRole: 'system', action: 'seed', target: `refund:${r.id}`, result: 'success', reason: `customer request from ${customer.email}` });
    }
    await tx.markSeeded();
    return { created: SEED_REFUNDS.length };
  });
}
