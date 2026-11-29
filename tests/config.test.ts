import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, unsafeSettings } from '../src/config.js';
import { JsonDataSource } from '../src/platform/adapters/json.js';
import { startPlatform } from '../src/platform/bootstrap.js';
import { seedDemoData } from '../src/platform/seed.js';
import { REFUND_CATEGORIES } from '../src/platform/types.js';

const okta = { OKTA_ISSUER: 'https://example.okta.com', OKTA_CLIENT_ID: 'id', OKTA_CLIENT_SECRET: 'secret' };

describe('safe change', () => {
  it('prod refuses DATA_SOURCE=json, http base URLs and weak session secrets', () => {
    const env = { ...okta, APP_ENV: 'prod', DATA_SOURCE: 'json', APP_BASE_URL: 'http://localhost:3000', SESSION_SECRET: 'short' };
    const problems = unsafeSettings(loadConfig(env), env);
    expect(problems.join('\n')).toMatch(/DATA_SOURCE=json is not allowed in prod/);
    expect(problems.join('\n')).toMatch(/APP_BASE_URL must be https/);
    expect(problems.join('\n')).toMatch(/SESSION_SECRET/);
  });

  it('prod refuses seeding on start', () => {
    const env = { ...okta, APP_ENV: 'prod', SEED_ON_START: 'true', APP_BASE_URL: 'https://refunds.example.com', SESSION_SECRET: 'x'.repeat(40) };
    expect(unsafeSettings(loadConfig(env), env)).toEqual(['SEED_ON_START is not allowed in prod']);
  });

  it('a clean prod config passes', () => {
    const env = { ...okta, APP_ENV: 'prod', APP_BASE_URL: 'https://refunds.example.com', SESSION_SECRET: 'x'.repeat(40) };
    expect(unsafeSettings(loadConfig(env), env)).toEqual([]);
  });

  it('rejects a custom authorization server issuer', () => {
    const env = { ...okta, OKTA_ISSUER: 'https://example.okta.com/oauth2/default' };
    expect(unsafeSettings(loadConfig(env), env).join()).toMatch(/org authorization server/);
  });

  it('prod refuses to start against a database that contains seed data', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'refunds-')), 'data.json');
    const ds = await JsonDataSource.open(file);
    await seedDemoData(ds, { agentEmail: 'a@example.com', managerEmail: 'm@example.com' });
    const cfg = { ...loadConfig({ ...okta, APP_ENV: 'prod' }), dataSource: 'json' as const, jsonFile: file };
    await expect(startPlatform(cfg, {})).rejects.toThrow(/contains seed data/);
  });

  it('seed data is fictional and idempotent', async () => {
    const ds = await JsonDataSource.open(join(mkdtempSync(join(tmpdir(), 'refunds-')), 'data.json'));
    expect(await seedDemoData(ds, { agentEmail: 'A@Example.com', managerEmail: 'm@example.com' })).toEqual({ created: 12 });
    expect(await seedDemoData(ds, { agentEmail: 'a@example.com', managerEmail: 'm@example.com' })).toEqual({ skipped: true });
    for (const c of await ds.listCustomers()) {
      expect(c.email).toMatch(/@example\.com$/);
      expect(Number(c.ssn.slice(0, 3))).toBeGreaterThanOrEqual(900);
    }
    const refunds = await ds.listRefunds({ teams: 'all' });
    expect(refunds.every((r) => r.createdBy === r.customerEmail && r.status === 'pending' && r.team === 'payments-ops' && r.decisions.length === 0)).toBe(true);
    expect(await ds.teamsForEmail('a@example.com')).toEqual(['payments-ops']);
    expect(refunds.every((r) => REFUND_CATEGORIES.includes(r.category) && r.reason.length > 10 && r.reason.length <= 80)).toBe(true);
    expect(new Set(refunds.map((r) => r.category)).size).toBeGreaterThanOrEqual(5);
  });
});
