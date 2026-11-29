import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const EnvConfig = z.object({
  env: z.enum(['dev', 'prod']),
  allowedDataSources: z.array(z.enum(['postgres', 'json'])).min(1),
  allowSeedData: z.boolean(),
  sessionMinutes: z.number().int().positive().max(30),
  cookieSecure: z.boolean(),
  requireHttpsBaseUrl: z.boolean(),
});

export interface AppConfig extends z.infer<typeof EnvConfig> {
  port: number;
  baseUrl: string;
  dataSource: 'postgres' | 'json';
  databaseUrl?: string;
  jsonFile: string;
  sessionSecret: string;
  okta: { issuer: string; clientId: string; clientSecret: string };
}

export function loadDotEnv(file = '.env'): void {
  if (existsSync(file)) process.loadEnvFile(file);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, configDir = resolve('config')): AppConfig {
  const appEnv = env.APP_ENV ?? 'dev';
  if (appEnv !== 'dev' && appEnv !== 'prod') throw new Error(`APP_ENV must be dev or prod, got "${appEnv}"`);
  const file = EnvConfig.parse(JSON.parse(readFileSync(resolve(configDir, `${appEnv}.json`), 'utf8')));
  const dataSource = (env.DATA_SOURCE ?? 'postgres') as AppConfig['dataSource'];
  if (dataSource !== 'postgres' && dataSource !== 'json') throw new Error(`DATA_SOURCE must be postgres or json, got "${String(dataSource)}"`);
  return {
    ...file,
    port: Number(env.PORT ?? 3000),
    baseUrl: (env.APP_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, ''),
    dataSource,
    databaseUrl: env.DATABASE_URL,
    jsonFile: env.JSON_DATA_FILE ?? 'data/refunds.json',
    sessionSecret: env.SESSION_SECRET ?? '',
    okta: {
      issuer: (env.OKTA_ISSUER ?? '').replace(/\/+$/, ''),
      clientId: env.OKTA_CLIENT_ID ?? '',
      clientSecret: env.OKTA_CLIENT_SECRET ?? '',
    },
  };
}

/** Returns every unsafe setting; prod refuses to start if this is non-empty. */
export function unsafeSettings(cfg: AppConfig, env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  if (!cfg.allowedDataSources.includes(cfg.dataSource)) problems.push(`DATA_SOURCE=${cfg.dataSource} is not allowed in ${cfg.env}`);
  if (!cfg.allowSeedData && env.SEED_ON_START === 'true') problems.push(`SEED_ON_START is not allowed in ${cfg.env}`);
  if (cfg.requireHttpsBaseUrl && !cfg.baseUrl.startsWith('https://')) problems.push(`APP_BASE_URL must be https in ${cfg.env}`);
  if (cfg.env === 'prod' && cfg.sessionSecret.length < 32) problems.push('SESSION_SECRET must be at least 32 characters in prod');
  if (cfg.env === 'prod' && !cfg.cookieSecure) problems.push('cookies must be secure in prod');
  if (cfg.okta.issuer.includes('/oauth2/')) problems.push('OKTA_ISSUER must be the org authorization server (no /oauth2/...)');
  if (!cfg.okta.issuer.startsWith('https://')) problems.push('OKTA_ISSUER must be an https URL');
  if (!cfg.okta.clientId || !cfg.okta.clientSecret) problems.push('OKTA_CLIENT_ID and OKTA_CLIENT_SECRET are required');
  return problems;
}
