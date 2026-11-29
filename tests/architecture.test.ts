import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('architecture', () => {
  it('no code outside src/platform touches storage', () => {
    const offenders: string[] = [];
    for (const file of files('src').filter((f) => !f.startsWith(join('src', 'platform')))) {
      const src = readFileSync(file, 'utf8');
      const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]!);
      for (const imp of imports) {
        const storage = imp === 'pg' || /platform\/(adapters|datasource|seed)/.test(imp);
        const fsOutsideConfig = /^(node:)?fs(\/promises)?$/.test(imp) && relative('src', file) !== 'config.ts';
        if (storage || fsOutsideConfig) offenders.push(`${file} imports ${imp}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('there is no export endpoint', () => {
    const routes = [...readFileSync('src/app.ts', 'utf8').matchAll(/app\.(get|post|put|patch|delete|use)\('([^']+)'/g)].map((m) => m[2]!);
    expect(routes.length).toBeGreaterThan(5);
    expect(routes.filter((r) => /export|download|csv|dump/i.test(r))).toEqual([]);
  });
});
