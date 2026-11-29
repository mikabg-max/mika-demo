import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { createOktaIdentityProvider } from './auth/oidc.js';
import { loadConfig, loadDotEnv, unsafeSettings } from './config.js';
import { startPlatform } from './platform/bootstrap.js';

loadDotEnv();
const cfg = loadConfig();
const problems = unsafeSettings(cfg);
if (problems.length && cfg.env === 'prod') {
  console.error(`Refusing to start in prod:\n - ${problems.join('\n - ')}`);
  process.exit(1);
}
for (const p of problems) console.warn(`[config] ${p}`);
if (!cfg.sessionSecret) {
  cfg.sessionSecret = randomBytes(32).toString('hex');
  console.warn('[config] SESSION_SECRET not set; using a random one (sessions reset on restart)');
}

let handle;
try {
  handle = await startPlatform(cfg);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

const app = createApp({
  platform: handle.platform,
  idp: createOktaIdentityProvider({ ...cfg.okta, baseUrl: cfg.baseUrl }),
  config: cfg,
});
const server = app.listen(cfg.port, () => console.info(`[refunds] ${cfg.env} on ${cfg.baseUrl} (data source: ${cfg.dataSource})`));

const shutdown = () => server.close(() => void handle.close().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
