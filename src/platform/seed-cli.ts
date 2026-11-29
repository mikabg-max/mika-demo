import { loadConfig, loadDotEnv } from '../config.js';
import { openDataSource } from './adapters/factory.js';
import { seedDemoData } from './seed.js';

loadDotEnv();
const cfg = loadConfig();
if (!cfg.allowSeedData) {
  console.error(`Seeding is not allowed in ${cfg.env}.`);
  process.exit(1);
}
const ds = await openDataSource({ kind: cfg.dataSource, databaseUrl: cfg.databaseUrl, jsonFile: cfg.jsonFile });
try {
  const result = await seedDemoData(ds, { agentEmail: process.env.AGENT_EMAIL ?? '', managerEmail: process.env.MANAGER_EMAIL ?? '' });
  console.log('skipped' in result ? 'Seed data already present; nothing to do.' : `Seeded ${result.created} refunds into ${cfg.dataSource}.`);
} finally {
  await ds.close();
}
