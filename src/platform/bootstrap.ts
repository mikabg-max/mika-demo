import type { AppConfig } from '../config.js';
import { openDataSource } from './adapters/factory.js';
import { Platform } from './index.js';
import { seedDemoData } from './seed.js';

export interface PlatformHandle {
  platform: Platform;
  close(): Promise<void>;
}

/** Composition root for storage: the only place outside platform/ that touches it is this call. */
export async function startPlatform(cfg: AppConfig, env: NodeJS.ProcessEnv = process.env): Promise<PlatformHandle> {
  const ds = await openDataSource({ kind: cfg.dataSource, databaseUrl: cfg.databaseUrl, jsonFile: cfg.jsonFile });
  try {
    if (!cfg.allowSeedData && (await ds.hasSeedData())) {
      throw new Error(`Refusing to start: the ${cfg.env} database contains seed data.`);
    }
    if (cfg.allowSeedData && env.SEED_ON_START === 'true') {
      await seedDemoData(ds, { agentEmail: env.AGENT_EMAIL ?? '', managerEmail: env.MANAGER_EMAIL ?? '' });
    }
  } catch (err) {
    await ds.close();
    throw err;
  }
  return { platform: new Platform(ds), close: () => ds.close() };
}
