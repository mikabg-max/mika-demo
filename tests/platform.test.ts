import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from '../src/platform/datasource.js';
import { Platform, PlatformDenied } from '../src/platform/index.js';
import { ADAPTERS, agent, compliance, CUSTOMER, lastAudit, manager, OTHER_CUSTOMER, otherTeamAgent, setupWorld } from './helpers.js';

async function denied(p: Promise<unknown>): Promise<PlatformDenied> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PlatformDenied);
  return err as PlatformDenied;
}

describe.each(ADAPTERS)('platform rules (%s adapter)', (kind) => {
  let ds: DataSource;
  let platform: Platform;

  beforeEach(async () => {
    ({ ds, platform } = await setupWorld(kind));
  });
  afterEach(async () => {
    await ds.close();
  });

  describe('identity', () => {
    it('denies a signed-in user with no refunds- group, and audits it', async () => {
      const result = await platform.signIn({ email: 'No.Group@Example.com', groups: ['Everyone', 'finance-readers'] });
      expect(result.ok).toBe(false);
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: 'no.group@example.com', action: 'sign_in', result: 'denied', actorRole: 'none' });
    });

    it('denies a user whose ID token has no groups claim at all', async () => {
      expect((await platform.signIn({ email: 'nobody@example.com' })).ok).toBe(false);
      expect(await lastAudit(ds)).toMatchObject({ action: 'sign_in', result: 'denied' });
    });

    it('maps refunds- groups to roles and lowercases the email', async () => {
      const result = await platform.signIn({ email: 'Agent.One@Example.COM', groups: ['refunds-agent', 'refunds-compliance', 'other'] });
      expect(result).toMatchObject({ ok: true, actor: { email: 'agent.one@example.com', roles: ['agent', 'compliance'] } });
      expect(await lastAudit(ds)).toMatchObject({ action: 'sign_in', result: 'success', actorRole: 'agent+compliance' });
    });
  });

  describe('row access', () => {
    it("an agent can't list or open another team's refunds", async () => {
      const r = await platform.createRefund(agent, { amount: '120', customerId: CUSTOMER.id, reason: 'Duplicate charge' });

      const visible = await platform.listRefunds(otherTeamAgent);
      expect(visible.map((x) => x.id)).not.toContain(r.id);

      const err = await denied(platform.getRefund(otherTeamAgent, r.id));
      expect(err.code).toBe('no_access');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: otherTeamAgent.email, action: 'view_refund', target: `refund:${r.id}`, result: 'denied' });
    });

    it('agents and managers see their own team; compliance sees every team', async () => {
      const mine = await platform.createRefund(agent, { amount: '50', customerId: CUSTOMER.id, reason: 'Fee refund' });
      const theirs = await platform.createRefund(otherTeamAgent, { amount: '60', customerId: OTHER_CUSTOMER.id, reason: 'Fee refund' });

      expect((await platform.listRefunds(manager)).map((r) => r.id)).toEqual([mine.id]);
      expect((await platform.listRefunds(otherTeamAgent)).map((r) => r.id)).toEqual([theirs.id]);
      expect((await platform.listRefunds(compliance)).map((r) => r.id).sort()).toEqual([mine.id, theirs.id].sort());
    });

    it("a manager can't approve another team's refund", async () => {
      const r = await platform.createRefund(otherTeamAgent, { amount: '900', customerId: OTHER_CUSTOMER.id, reason: 'Outage credit' });
      expect((await denied(platform.decide(manager, r.id, 'approve'))).code).toBe('no_access');
      expect(await lastAudit(ds)).toMatchObject({ action: 'approve', result: 'denied' });
    });
  });

  describe('SSN masking', () => {
    it('masks the SSN for everyone by default, including compliance', async () => {
      const r = await platform.createRefund(agent, { amount: '75', customerId: CUSTOMER.id, reason: 'Late fee' });
      for (const actor of [agent, manager, compliance]) {
        const list = await platform.listRefunds(actor);
        const detail = await platform.getRefund(actor, r.id);
        expect(detail.refund.customerSsnMasked).toBe('***-**-4321');
        expect(JSON.stringify([list, detail])).not.toContain(CUSTOMER.ssn);
      }
    });

    it('only compliance can reveal, only with a reason, and both outcomes are audited', async () => {
      const r = await platform.createRefund(agent, { amount: '75', customerId: CUSTOMER.id, reason: 'Late fee' });

      expect((await denied(platform.revealSsn(agent, r.id, 'I want to see it'))).code).toBe('not_permitted');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: agent.email, action: 'reveal_ssn', result: 'denied' });

      expect((await denied(platform.revealSsn(compliance, r.id, '  '))).code).toBe('invalid_input');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: compliance.email, action: 'reveal_ssn', result: 'denied' });

      expect(await platform.revealSsn(compliance, r.id, 'KYC check for case 4821')).toBe(CUSTOMER.ssn);
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: compliance.email, action: 'reveal_ssn', result: 'success', reason: 'KYC check for case 4821' });
    });
  });

  describe('approvals', () => {
    it('$500 or less is approved on creation', async () => {
      const r = await platform.createRefund(agent, { amount: '300', customerId: CUSTOMER.id, reason: 'Small refund' });
      expect(r).toMatchObject({ status: 'approved', requiredApprovals: [] });
      const atLimit = await platform.createRefund(agent, { amount: '500.00', customerId: CUSTOMER.id, reason: 'At limit' });
      expect(atLimit.status).toBe('approved');
    });

    it('$600 needs a manager', async () => {
      const r = await platform.createRefund(agent, { amount: '600', customerId: CUSTOMER.id, reason: 'Medium refund' });
      expect(r).toMatchObject({ status: 'pending', requiredApprovals: ['manager'] });

      expect((await denied(platform.decide(agent, r.id, 'approve'))).code).toBe('self_approval');
      expect((await denied(platform.decide(compliance, r.id, 'approve'))).code).toBe('not_permitted');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: compliance.email, action: 'approve', result: 'denied' });

      expect((await platform.decide(manager, r.id, 'approve')).status).toBe('approved');
    });

    it('$6,000 needs a manager AND compliance', async () => {
      const r = await platform.createRefund(agent, { amount: '6,000', customerId: CUSTOMER.id, reason: 'Large refund' });
      expect(r).toMatchObject({ status: 'pending', requiredApprovals: ['manager', 'compliance'] });

      const afterManager = await platform.decide(manager, r.id, 'approve');
      expect(afterManager.status).toBe('pending');
      expect((await denied(platform.decide(manager, r.id, 'approve'))).code).toBe('already_signed');

      const afterCompliance = await platform.decide(compliance, r.id, 'approve');
      expect(afterCompliance.status).toBe('approved');
      expect(afterCompliance.decisions.map((d) => d.role)).toEqual(['manager', 'compliance']);
    });

    it('refuses self-approval with a clear message and audits the attempt', async () => {
      const r = await platform.createRefund(manager, { amount: '700', customerId: CUSTOMER.id, reason: 'Manager request' });

      const detail = await platform.getRefund(manager, r.id);
      expect(detail.decide).toMatchObject({ allowed: false, code: 'self_approval' });

      const err = await denied(platform.decide(manager, r.id, 'approve'));
      expect(err.code).toBe('self_approval');
      expect(err.message).toMatch(/self-approval isn't allowed/i);
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: manager.email, action: 'self_approval_attempt', result: 'denied', target: `refund:${r.id}` });
      expect((await platform.getRefund(compliance, r.id)).refund.status).toBe('pending');
    });

    it('a decided refund cannot change', async () => {
      const r = await platform.createRefund(agent, { amount: '900', customerId: CUSTOMER.id, reason: 'Rejected later' });
      expect((await platform.decide(manager, r.id, 'reject')).status).toBe('rejected');
      const err = await denied(platform.decide(compliance, r.id, 'approve'));
      expect(err.code).toBe('already_decided');
      expect(await lastAudit(ds)).toMatchObject({ action: 'approve', result: 'denied' });
      await expect(ds.recordDecision({ refundId: r.id, decidedBy: compliance.email, role: 'compliance', decision: 'approve', comment: '', newStatus: 'approved' })).rejects.toThrow();
    });

    it('enforces amount and input rules in the data layer, and audits refusals', async () => {
      for (const amount of ['0', '-5', 'abc', '25000.01', '1.234']) {
        expect((await denied(platform.createRefund(agent, { amount, customerId: CUSTOMER.id, reason: 'Bad amount' }))).code).toBe('invalid_input');
        expect(await lastAudit(ds)).toMatchObject({ action: 'create_refund', result: 'denied' });
      }
      expect((await denied(platform.createRefund(agent, { amount: '10', customerId: 'cus_nope', reason: 'Unknown customer' }))).code).toBe('invalid_input');
      expect((await denied(platform.createRefund(compliance, { amount: '10', customerId: CUSTOMER.id, reason: 'Compliance' }))).code).toBe('not_permitted');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: compliance.email, action: 'create_refund', result: 'denied' });
    });
  });

  describe('audit', () => {
    it('records every successful action', async () => {
      const r = await platform.createRefund(agent, { amount: '6000', customerId: CUSTOMER.id, reason: 'Audit trail' });
      await platform.decide(manager, r.id, 'approve');
      await platform.decide(compliance, r.id, 'approve');
      await platform.listAudit(compliance);
      const actions = (await ds.listAudit()).map((e) => `${e.action}:${e.result}`).reverse();
      expect(actions).toEqual(['create_refund:success', 'approve:success', 'approve:success', 'view_audit:success']);
    });

    it('only compliance can read the audit log', async () => {
      expect((await denied(platform.listAudit(manager))).code).toBe('not_permitted');
      expect(await lastAudit(ds)).toMatchObject({ action: 'view_audit', result: 'denied' });
    });

    it('writes the audit row in the same transaction as the change', async () => {
      const failingAudit = new Proxy(ds, {
        get(target, prop, receiver) {
          if (prop === 'transaction') {
            return (fn: (tx: DataSource) => Promise<unknown>) =>
              target.transaction((tx) =>
                fn(new Proxy(tx, { get: (t, p) => (p === 'appendAudit' ? () => Promise.reject(new Error('audit down')) : Reflect.get(t, p).bind(t)) })),
              );
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      const fragile = new Platform(failingAudit as DataSource);
      await expect(fragile.createRefund(agent, { amount: '42', customerId: CUSTOMER.id, reason: 'Should roll back' })).rejects.toThrow('audit down');
      expect(await ds.listRefunds({ teams: 'all' })).toHaveLength(0);
    });

    it('exposes no way to update or delete audit rows', async () => {
      await platform.signIn({ email: 'x@example.com', groups: [] });
      const proto = Object.getOwnPropertyNames(Object.getPrototypeOf(ds));
      expect(proto.filter((m) => /audit/i.test(m))).toEqual(expect.arrayContaining(['appendAudit', 'listAudit']));
      expect(proto.filter((m) => /(update|delete|remove|truncate|clear)/i.test(m))).toEqual([]);

      const [row] = await ds.listAudit();
      row!.reason = 'tampered';
      expect((await ds.listAudit())[0]!.reason).not.toBe('tampered');
    });
  });
});
