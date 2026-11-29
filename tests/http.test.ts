import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { IdentityProvider } from '../src/auth/oidc.js';
import type { DataSource } from '../src/platform/datasource.js';
import { ADAPTERS, CUSTOMER, lastAudit, manager, setupWorld } from './helpers.js';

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

  beforeEach(async () => {
    const world = await setupWorld(kind);
    ds = world.ds;
    app = createApp({
      platform: world.platform,
      idp: fakeIdp(() => claims),
      config: { baseUrl: 'http://localhost:3000', sessionSecret: 'test-secret-test-secret-test-secret', sessionMinutes: 30, cookieSecure: false },
      logger: { info() {}, warn() {}, error() {} },
    });
  });
  afterEach(async () => {
    await ds.close();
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

  it('shows masked SSNs, hides Approve on your own request, and explains why', async () => {
    const { agentReq, res } = await signIn({ email: manager.email, groups: ['refunds-manager'] });
    expect(res.status).toBe(302);
    const form = await agentReq.get('/refunds/new').expect(200);
    const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(form.text)![1]!;
    const created = await agentReq.post('/refunds').type('form').send({ _csrf: csrf, customerId: CUSTOMER.id, amount: '700', reason: 'Goodwill credit' }).expect(302);

    const page = await agentReq.get(created.headers.location!).expect(200);
    expect(page.text).toContain('***-**-4321');
    expect(page.text).not.toContain(CUSTOMER.ssn);
    expect(page.text).not.toContain('value="approve"');
    expect(page.text).toContain('Self-approval isn&#39;t allowed');

    const list = await agentReq.get('/refunds').expect(200);
    expect(list.text).not.toContain(CUSTOMER.ssn);
  });

  it('rejects form posts without a valid CSRF token', async () => {
    const { agentReq } = await signIn({ email: manager.email, groups: ['refunds-manager'] });
    await agentReq.post('/refunds').type('form').send({ customerId: CUSTOMER.id, amount: '10', reason: 'No token' }).expect(403);
    expect(await lastAudit(ds)).toMatchObject({ action: 'access_denied', result: 'denied' });
  });

  it('non-compliance users get a refusal on the audit page, and it is audited', async () => {
    const { agentReq } = await signIn({ email: manager.email, groups: ['refunds-manager'] });
    await agentReq.get('/audit').expect(403);
    expect(await lastAudit(ds)).toMatchObject({ action: 'view_audit', result: 'denied' });
  });
});
