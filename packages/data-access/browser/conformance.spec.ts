import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { StorageHealth } from '../src/indexeddb/index.ts';
import type { ConformanceResult } from '../src/testing/index.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const requireFrom = createRequire(join(packageRoot, 'package.json'));
const dexieModule = join(dirname(requireFrom.resolve('dexie/package.json')), 'dist/dexie.mjs');
const zodDir = dirname(
  createRequire(join(packageRoot, '../contracts/package.json')).resolve('zod/package.json'),
);
const ORIGIN = 'http://localhost:4173';

declare global {
  interface Window {
    runEp005: () => Promise<{
      results: ConformanceResult[];
      compatibility: ConformanceResult[];
      health: StorageHealth;
    }>;
  }
}

test('IndexedDB adapter passes the conformance suite', async ({ page, browserName, browser }) => {
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    let file = join(packageRoot, path);
    if (path === '/vendor/dexie.mjs') file = dexieModule;
    else if (path.startsWith('/vendor/zod/'))
      file = join(zodDir, path.slice('/vendor/zod/'.length));
    else if (path.startsWith('/dist/')) file = join(packageRoot, 'browser-dist', path.slice(6));
    return route.fulfill({ path: file });
  });
  await page.goto(`${ORIGIN}/browser/index.html`);
  await expect(page.locator('#status')).toHaveText('ready');
  const { results, compatibility, health } = await page.evaluate(() => window.runEp005());

  mkdirSync(join(packageRoot, 'test-results'), { recursive: true });
  writeFileSync(
    join(packageRoot, 'test-results', `indexeddb-${browserName}.json`),
    `${JSON.stringify({ browser: browser.version(), health, results, compatibility }, null, 2)}\n`,
  );
  expect(results.filter((r) => !r.ok)).toEqual([]);
  expect(results.length).toBe(48);
  expect(compatibility.filter((r) => !r.ok)).toEqual([]);
  expect(compatibility.length).toBe(10);
  expect(health.supported).toBe(true);
});
