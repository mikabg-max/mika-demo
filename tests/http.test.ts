import session from 'express-session';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { IdentityProvider } from '../src/auth/oidc.js';
import type { DataSource } from '../src/platform/datasource.js';
import { ADAPTERS, agent, CUSTOMER, lastAudit, manager, setupWorld, submitRefund } from './helpers.js';

/** Stands in for Okta's token endpoint so routes can be exercised; the claims mirror a real Okta ID token. */
function fakeIdp(claims: () => Record<string, unknown>): IdentityProvider {
  return {
    begin: async () => ({ url: 'https://okta.test/oauth2/v1/authorize?state=s1', checks: { state: 's1', nonce: 'n1', codeVerifier: 'v1' } }),
    complete: async (url, checks) => {
      if (url.searchParams.get('state') !== checks.state) throw Object.assign(new Error('state mismatch'), { error: 'state_mismatch' });
      return { claims: claims(), idToken: 'id.token.sig' };
    },
    logoutUrl: async () => 'https://okta.test/logout',
  };
}

describe.each(ADAPTERS)('http (%s adapter)', (kind) => {
  let ds: DataSource;
  let claims: Record<string, unknown>;
  let app: ReturnType<typeof createApp>;
  let idp: IdentityProvider;
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

  beforeEach(async () => {
    const world = await setupWorld(kind);
    ds = world.ds;
    idp = fakeIdp(() => claims);
    app = createApp({
      platform: world.platform,
      idp,
      config: { baseUrl: 'http://localhost:3000', sessionSecret: 'test-secret-test-secret-test-secret', sessionMinutes: 30, cookieSecure: false },
      logger,
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    logger.info.mockReset();
    logger.warn.mockReset();
    logger.error.mockReset();
    await ds.close();
  });

  const storeFails = (op: 'set' | 'destroy') =>
    vi.spyOn(session.MemoryStore.prototype, op).mockImplementation(function (...args: unknown[]) {
      (args.at(-1) as (err: Error) => void)(new Error(`store ${op} down`));
    });

  async function signIn(c: Record<string, unknown>) {
    claims = c;
    const agentReq = request.agent(app);
    await agentReq.get('/login').expect(302);
    const res = await agentReq.get('/auth/callback?code=c1&state=s1');
    return { agentReq, res };
  }

  it('a signed-in user with no refunds- group gets a 403 page, and it is audited', async () => {
    const { agentReq, res } = await signIn({ email: 'Outsider@Example.com', name: 'Outsider' });
    expect(res.status).toBe(403);
    expect(res.text).toContain('No access');
    expect(await lastAudit(ds)).toMatchObject({ actorEmail: 'outsider@example.com', action: 'sign_in', result: 'denied' });
    await agentReq.get('/refunds').expect(302).expect('location', '/login');
  });

  it('unauthenticated requests are sent to sign in', async () => {
    await request(app).get('/refunds').expect(302).expect('location', '/login');
    await request(app).get('/audit').expect(302);
  });

  it('shows masked SSNs and only offers Approve/Reject when the role may decide', async () => {
    const big = await submitRefund(ds, { dollars: 700 });
    const small = await submitRefund(ds, { dollars: 300 });
    const { agentReq, res } = await signIn({ email: agent.email, groups: ['refunds-agent'] });
    expect(res.status).toBe(302);

    const bigPage = await agentReq.get(`/refunds/${big.id}`).expect(200);
    expect(bigPage.text).toContain('***-**-4321');
    expect(bigPage.text).not.toContain(CUSTOMER.ssn);
    expect(bigPage.text).not.toContain('value="approve"');
    expect(bigPage.text).toContain('You can approve or reject refunds up to $500.00');

    const smallPage = await agentReq.get(`/refunds/${small.id}`).expect(200);
    expect(smallPage.text).toContain('value="approve"');
    expect(smallPage.text).toContain('value="reject"');
    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(smallPage.text)![1]!;
    await agentReq.post(`/refunds/${small.id}/decision`).type('form').send({ _csrf: csrf, decision: 'approve' }).expect(302);
    expect((await ds.getRefund(small.id))!.status).toBe('approved');

    const list = await agentReq.get('/refunds').expect(200);
    expect(list.text).not.toContain(CUSTOMER.ssn);
    expect(list.text).not.toContain('New request');
  });

  it('offers Approve/Reject on list rows only where the role may decide, and decides from the list', async () => {
    const big = await submitRefund(ds, { dollars: 700 });
    const small = await submitRefund(ds, { dollars: 300 });
    const { agentReq } = await signIn({ email: agent.email, groups: ['refunds-agent'] });
    const list = await agentReq.get('/refunds?status=pending').expect(200);
    expect(list.text).toContain(`aria-label="Approve refund #${small.id}"`);
    expect(list.text).toContain(`aria-label="Reject refund #${small.id}"`);
    expect(list.text).not.toContain(`aria-label="Approve refund #${big.id}"`);
    expect(list.text).not.toContain(`aria-label="Reject refund #${big.id}"`);

    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(list.text)![1]!;
    const res = await agentReq.post(`/refunds/${small.id}/decision`).type('form').send({ _csrf: csrf, decision: 'reject', from: 'list', status: 'pending' }).expect(302);
    expect(res.headers.location).toBe(`/refunds?decided=reject&id=${small.id}&status=pending`);
    expect((await ds.getRefund(small.id))!.status).toBe('rejected');
    const after = await agentReq.get(res.headers.location!).expect(200);
    expect(after.text).toContain(`Rejected #${small.id}`);
    expect(after.text).not.toContain(`aria-label="Reject refund #${small.id}"`);

    await agentReq.post(`/refunds/${big.id}/decision`).type('form').send({ _csrf: csrf, decision: 'approve', from: 'list' }).expect(403);
    expect((await ds.getRefund(big.id))!.status).toBe('pending');
  });

  it('there is no SSN reveal path', async () => {
    const r = await submitRefund(ds, { dollars: 100 });
    const { agentReq } = await signIn({ email: 'sam.smith@example.com', groups: ['refunds-compliance'] });
    const page = await agentReq.get(`/refunds/${r.id}`).expect(200);
    expect(page.text).not.toContain('Reveal SSN');
    expect(page.text).not.toContain(CUSTOMER.ssn);
    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(page.text)![1]!;
    await agentReq.post(`/refunds/${r.id}/reveal-ssn`).type('form').send({ _csrf: csrf, reason: 'Identity check 4821' }).expect(404);
  });

  it('employees have no way to create a refund', async () => {
    const { agentReq } = await signIn({ email: manager.email, groups: ['refunds-manager'] });
    await agentReq.get('/refunds/new').expect(404);
    const page = await agentReq.get('/refunds').expect(200);
    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(page.text)![1]!;
    await agentReq.post('/refunds').type('form').send({ _csrf: csrf, customerId: CUSTOMER.id, amount: '10', reason: 'Nope' }).expect(404);
    expect(await ds.listRefunds({ teams: 'all' })).toHaveLength(0);
  });

  it('rejects form posts without a valid CSRF token', async () => {
    const r = await submitRefund(ds, { dollars: 900 });
    const { agentReq } = await signIn({ email: manager.email, groups: ['refunds-manager'] });
    await agentReq.post(`/refunds/${r.id}/decision`).type('form').send({ decision: 'approve' }).expect(403);
    expect(await lastAudit(ds)).toMatchObject({ action: 'access_denied', result: 'denied' });
    expect((await ds.getRefund(r.id))!.status).toBe('pending');
  });

  it('every refunds group sees the Audit log link and can open it, and the view is audited', async () => {
    for (const group of ['refunds-agent', 'refunds-manager', 'refunds-compliance']) {
      const { agentReq } = await signIn({ email: `${group}@example.com`, groups: [group] });
      expect((await agentReq.get('/refunds').expect(200)).text).toContain('href="/audit"');
      await agentReq.get('/audit').expect(200);
      expect(await lastAudit(ds)).toMatchObject({ actorEmail: `${group}@example.com`, action: 'view_audit', result: 'success' });
    }
  });

  it('signs in and out: the session ends and the user is sent to the Okta logout URL', async () => {
    const { agentReq, res } = await signIn({ email: agent.email, groups: ['refunds-agent'] });
    expect(res.headers.location).toBe('/refunds');
    const page = await agentReq.get('/refunds').expect(200);
    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(page.text)![1]!;
    await agentReq.post('/logout').type('form').send({ _csrf: csrf }).expect(302).expect('location', 'https://okta.test/logout');
    await agentReq.get('/refunds').expect(302).expect('location', '/login');
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('shows an error page and logs when the session cannot be saved at /login', async () => {
    storeFails('set');
    const res = await request(app).get('/login').expect(500);
    expect(res.text).toContain('Could not save your session');
    expect(logger.error).toHaveBeenCalledWith('[session] save failed', 'store set down');
  });

  it('shows an error page instead of redirecting when the signed-in session cannot be saved', async () => {
    claims = { email: agent.email, groups: ['refunds-agent'] };
    const agentReq = request.agent(app);
    await agentReq.get('/login').expect(302);
    storeFails('set');
    const res = await agentReq.get('/auth/callback?code=c1&state=s1').expect(500);
    expect(res.text).toContain('Could not save your session');
    expect(logger.error).toHaveBeenCalledWith('[session] save failed', 'store set down');
  });

  it('shows an error page instead of the no-access page when that session cannot be saved', async () => {
    claims = { email: 'outsider@example.com' };
    const agentReq = request.agent(app);
    await agentReq.get('/login').expect(302);
    storeFails('set');
    const res = await agentReq.get('/auth/callback?code=c1&state=s1').expect(500);
    expect(res.text).not.toContain('No access');
    expect(logger.error).toHaveBeenCalledWith('[session] save failed', 'store set down');
  });

  it('shows an error page and logs when an expired session cannot be destroyed', async () => {
    const { agentReq } = await signIn({ email: 'outsider@example.com' });
    storeFails('destroy');
    const res = await agentReq.get('/refunds').expect(500);
    expect(res.text).toContain('Could not end your session');
    expect(logger.error).toHaveBeenCalledWith('[session] destroy failed', 'store destroy down');
  });

  it('shows an error page on sign out when the session cannot be destroyed, and keeps the session', async () => {
    const { agentReq } = await signIn({ email: agent.email, groups: ['refunds-agent'] });
    const page = await agentReq.get('/refunds').expect(200);
    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(page.text)![1]!;
    const destroy = storeFails('destroy');
    const res = await agentReq.post('/logout').type('form').send({ _csrf: csrf }).expect(500);
    expect(res.text).toContain('Could not end your session');
    expect(res.headers['set-cookie'] ?? []).not.toEqual(expect.arrayContaining([expect.stringMatching(/^refunds\.sid=;/)]));
    expect(logger.error).toHaveBeenCalledWith('[session] destroy failed', 'store destroy down');
    destroy.mockRestore();
    await agentReq.get('/refunds').expect(200);
  });

  it('logs a warning and falls back to the app URL when the Okta logout URL fails', async () => {
    idp.logoutUrl = async () => {
      throw Object.assign(new Error('discovery failed'), { code: 'OAUTH_RESPONSE_IS_NOT_CONFORM' });
    };
    const { agentReq } = await signIn({ email: agent.email, groups: ['refunds-agent'] });
    const page = await agentReq.get('/refunds').expect(200);
    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(page.text)![1]!;
    await agentReq.post('/logout').type('form').send({ _csrf: csrf }).expect(302).expect('location', 'http://localhost:3000');
    expect(logger.warn).toHaveBeenCalledWith('[auth] logout url failed: OAUTH_RESPONSE_IS_NOT_CONFORM');
    await agentReq.get('/refunds').expect(302).expect('location', '/login');
  });
});
