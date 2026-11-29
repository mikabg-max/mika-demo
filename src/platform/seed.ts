import type { DataSource } from './datasource.js';
import { requiredApprovalsFor } from './policy.js';
import type { CustomerRecord } from './types.js';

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

const SEED_REFUNDS: [customerId: string, amountCents: number, reason: string][] = [
  ['cus_ava', 4_999, 'Duplicate charge on monthly plan'],
  ['cus_ben', 12_000, 'Service outage credit'],
  ['cus_chloe', 32_500, 'Cancelled within trial window'],
  ['cus_diego', 49_900, 'Card charged twice at checkout'],
  ['cus_emma', 65_000, 'Annual plan downgrade proration'],
  ['cus_farah', 89_000, 'Disputed wire fee'],
  ['cus_gus', 1_250_00, 'Chargeback pre-emption'],
  ['cus_hana', 2_400_00, 'Overbilled usage tier'],
  ['cus_ava', 4_750_00, 'Enterprise invoice correction'],
  ['cus_ben', 5_200_00, 'Contract termination refund'],
  ['cus_chloe', 7_800_00, 'Fraudulent transactions reimbursed'],
  ['cus_diego', 12_000_00, 'Escrow release error'],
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
    for (const [customerId, amountCents, reason] of SEED_REFUNDS) {
      const requiredApprovals = requiredApprovalsFor(amountCents);
      const r = await tx.createRefund({
        team: SEED_TEAM,
        customerId,
        amountCents,
        reason,
        status: requiredApprovals.length ? 'pending' : 'approved',
        requiredApprovals,
        createdBy: agent,
      });
      await tx.appendAudit({ actorEmail: 'system:seed', actorRole: 'system', action: 'seed', target: `refund:${r.id}`, result: 'success', reason: `seeded on behalf of ${agent}` });
    }
    await tx.markSeeded();
    return { created: SEED_REFUNDS.length };
  });
}
