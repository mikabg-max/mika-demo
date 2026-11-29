import type { DataSource } from '../datasource.js';
import { JsonDataSource } from './json.js';
import { PostgresDataSource } from './postgres.js';

export type DataSourceKind = 'postgres' | 'json';

export async function openDataSource(opts: { kind: DataSourceKind; databaseUrl?: string; jsonFile?: string; schema?: string }): Promise<DataSource> {
  if (opts.kind === 'postgres') {
    if (!opts.databaseUrl) throw new Error('DATABASE_URL is required for DATA_SOURCE=postgres');
    return PostgresDataSource.connect({ connectionString: opts.databaseUrl, schema: opts.schema });
  }
  if (opts.kind === 'json') return JsonDataSource.open(opts.jsonFile ?? 'data/refunds.json');
  throw new Error(`Unknown DATA_SOURCE: ${String(opts.kind)}`);
}
