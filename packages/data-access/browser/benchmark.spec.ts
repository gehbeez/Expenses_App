import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { BenchmarkReport } from '../../application/src/testing/benchmark.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const requireFrom = createRequire(join(packageRoot, 'package.json'));
const dexieModule = join(dirname(requireFrom.resolve('dexie/package.json')), 'dist/dexie.mjs');
const zodDir = dirname(
  createRequire(join(packageRoot, '../contracts/package.json')).resolve('zod/package.json'),
);
const ORIGIN = 'http://localhost:4173';

declare global {
  interface Window {
    runEp037: (entries: number) => Promise<BenchmarkReport>;
  }
}

for (const entries of [10_000, 50_000]) {
  test(`IndexedDB at ${String(entries)} entries`, async ({ page, browserName, browser }) => {
    await page.route(`${ORIGIN}/**`, (route) => {
      const path = new URL(route.request().url()).pathname;
      let file = join(packageRoot, path);
      if (path === '/vendor/dexie.mjs') file = dexieModule;
      else if (path.startsWith('/vendor/zod/'))
        file = join(zodDir, path.slice('/vendor/zod/'.length));
      else if (path.startsWith('/dist/')) file = join(packageRoot, 'browser-dist', path.slice(6));
      return route.fulfill({ path: file });
    });
    await page.goto(`${ORIGIN}/browser/benchmark.html`);
    await expect(page.locator('#status')).toHaveText('ready');
    const report = await page.evaluate((n) => window.runEp037(n), entries);
    expect(report.balancesMatchLedger).toBe(true);
    mkdirSync(join(packageRoot, 'bench-results'), { recursive: true });
    writeFileSync(
      join(packageRoot, 'bench-results', `${browserName}-${String(entries)}.json`),
      `${JSON.stringify({ browser: browser.version(), ...report }, null, 2)}\n`,
    );
  });
}
