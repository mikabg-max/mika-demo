import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from '../src/platform/datasource.js';
import { Platform, PlatformDenied } from '../src/platform/index.js';
import { ADAPTERS, agent, compliance, CUSTOMER, lastAudit, manager, OTHER_CUSTOMER, otherTeamAgent, setupWorld, submitRefund } from './helpers.js';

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
      const r = await submitRefund(ds, { dollars: 120 });

      const { refunds: visible } = await platform.listRefunds(otherTeamAgent);
      expect(visible.map((x) => x.id)).not.toContain(r.id);

      const err = await denied(platform.getRefund(otherTeamAgent, r.id));
      expect(err.code).toBe('no_access');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: otherTeamAgent.email, action: 'view_refund', target: `refund:${r.id}`, result: 'denied' });
    });

    it('agents and managers see their own team; compliance sees every team', async () => {
      const mine = await submitRefund(ds, { dollars: 50 });
      const theirs = await submitRefund(ds, { team: 'card-disputes', customer: OTHER_CUSTOMER, dollars: 60 });

      expect((await platform.listRefunds(manager)).refunds.map((r) => r.id)).toEqual([mine.id]);
      expect((await platform.listRefunds(otherTeamAgent)).refunds.map((r) => r.id)).toEqual([theirs.id]);
      expect((await platform.listRefunds(compliance)).refunds.map((r) => r.id).sort()).toEqual([mine.id, theirs.id].sort());
    });

    it('reports the team scope each list was drawn from', async () => {
      expect((await platform.listRefunds(manager)).scope).toEqual(['payments-ops']);
      expect((await platform.listRefunds(otherTeamAgent)).scope).toEqual(['card-disputes']);
      expect((await platform.listRefunds(compliance)).scope).toBe('all');
    });

    it('opening or deciding a missing refund is denied as not found, and audited', async () => {
      expect((await denied(platform.getRefund(manager, '999999'))).code).toBe('not_found');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: manager.email, action: 'view_refund', target: 'refund:999999', result: 'denied' });
      expect((await denied(platform.decide(manager, '999999', 'reject'))).code).toBe('not_found');
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: manager.email, action: 'reject', target: 'refund:999999', result: 'denied' });
    });

    it("a manager can't approve another team's refund", async () => {
      const r = await submitRefund(ds, { team: 'card-disputes', customer: OTHER_CUSTOMER, dollars: 900 });
      expect((await denied(platform.decide(manager, r.id, 'approve'))).code).toBe('no_access');
      expect(await lastAudit(ds)).toMatchObject({ action: 'approve', result: 'denied' });
    });
  });

  describe('SSN masking', () => {
    it('masks the SSN for everyone by default, including compliance', async () => {
      const r = await submitRefund(ds, { dollars: 75 });
      for (const actor of [agent, manager, compliance]) {
        const list = await platform.listRefunds(actor);
        const detail = await platform.getRefund(actor, r.id);
        expect(detail.refund.customerSsnMasked).toBe('***-**-4321');
        expect(JSON.stringify([list, detail])).not.toContain(CUSTOMER.ssn);
      }
    });

  });

  describe('approvals', () => {
    it('agents, managers and compliance can each approve or reject $500 or less', async () => {
      const a = await submitRefund(ds, { dollars: 300 });
      expect(await platform.decide(agent, a.id, 'approve')).toMatchObject({ status: 'approved', decisions: [{ role: 'agent', decidedBy: agent.email }] });
      const c = await submitRefund(ds, { dollars: 500 });
      expect(await platform.decide(compliance, c.id, 'reject')).toMatchObject({ status: 'rejected', decisions: [{ role: 'compliance' }] });
      const m = await submitRefund(ds, { dollars: 450 });
      expect((await platform.decide(manager, m.id, 'approve')).status).toBe('approved');
    });

    for (const [actor, max, label] of [[agent, 500, '$500.00'], [compliance, 5000, '$5,000.00']] as const) {
      it(`${actor.roles[0]} can decide up to ${label} and is refused above it, with an audit row`, async () => {
        const atLimit = await submitRefund(ds, { dollars: max });
        expect((await platform.decide(actor, atLimit.id, 'approve')).status).toBe('approved');
        const over = await submitRefund(ds, { dollars: max + 0.01 });
        for (const decision of ['approve', 'reject'] as const) {
          expect((await platform.getRefund(actor, over.id)).decide).toMatchObject({ allowed: false, code: 'not_permitted' });
          const err = await denied(platform.decide(actor, over.id, decision));
          expect(err.message).toContain(`up to ${label}`);
          expect(await lastAudit(ds)).toMatchObject({ actorEmail: actor.email, action: decision, result: 'denied' });
        }
        expect((await platform.decide(manager, over.id, 'reject')).status).toBe('rejected');
      });
    }

    it('a manager can approve any amount', async () => {
      const r = await submitRefund(ds, { dollars: 12_000 });
      expect(await platform.decide(manager, r.id, 'approve')).toMatchObject({ status: 'approved', decisions: [{ role: 'manager' }] });
    });

    it('refuses self-approval when an employee is also the requesting customer, and audits it', async () => {
      const r = await submitRefund(ds, { dollars: 700, createdBy: manager.email });
      expect((await platform.getRefund(manager, r.id)).decide).toMatchObject({ allowed: false, code: 'self_approval' });
      const err = await denied(platform.decide(manager, r.id, 'approve'));
      expect(err.message).toMatch(/self-approval isn't allowed/i);
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: manager.email, action: 'self_approval_attempt', result: 'denied', target: `refund:${r.id}` });
      expect((await platform.getRefund(compliance, r.id)).refund.status).toBe('pending');
    });

    it('a decided refund cannot change', async () => {
      const r = await submitRefund(ds, { dollars: 200 });
      expect((await platform.decide(agent, r.id, 'reject')).status).toBe('rejected');
      expect((await denied(platform.decide(manager, r.id, 'approve'))).code).toBe('already_decided');
      expect(await lastAudit(ds)).toMatchObject({ action: 'approve', result: 'denied' });
      await expect(ds.recordDecision({ refundId: r.id, decidedBy: manager.email, role: 'manager', decision: 'approve', comment: '', newStatus: 'approved' })).rejects.toThrow();
    });

    it('the data layer enforces the role limits even if the policy check is bypassed', async () => {
      const r = await submitRefund(ds, { dollars: 800 });
      await expect(ds.recordDecision({ refundId: r.id, decidedBy: agent.email, role: 'agent', decision: 'approve', comment: '', newStatus: 'approved' })).rejects.toThrow(/up to \$500/);
      const big = await submitRefund(ds, { dollars: 6000 });
      await expect(ds.recordDecision({ refundId: big.id, decidedBy: compliance.email, role: 'compliance', decision: 'approve', comment: '', newStatus: 'approved' })).rejects.toThrow(/up to \$5,000/);
    });

    it('rejects decisions other than approve or reject', async () => {
      const r = await submitRefund(ds, { dollars: 100 });
      expect((await denied(platform.decide(manager, r.id, 'refund-it'))).code).toBe('invalid_input');
    });
  });

  describe('audit', () => {
    it('records every successful action', async () => {
      const r = await submitRefund(ds, { dollars: 6000 });
      await platform.getRefund(manager, r.id);
      await platform.decide(manager, r.id, 'approve');
      await platform.listAudit(compliance);
      const actions = (await ds.listAudit()).map((e) => `${e.action}:${e.result}`).reverse();
      expect(actions).toEqual(['view_refund:success', 'approve:success', 'view_audit:success']);
    });

    it('every refunds role can read the audit log; an actor with no role cannot', async () => {
      for (const actor of [agent, manager, compliance]) expect((await platform.listAudit(actor)).length).toBeGreaterThan(0);
      expect((await denied(platform.listAudit({ ...agent, roles: [] }))).code).toBe('not_permitted');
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
      const r = await submitRefund(ds, { dollars: 42 });
      await expect(fragile.decide(manager, r.id, 'approve')).rejects.toThrow('audit down');
      expect(await ds.getRefund(r.id)).toMatchObject({ status: 'pending', decisions: [] });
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
