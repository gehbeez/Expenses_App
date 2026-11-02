import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { ProbeReport } from '../src/probes.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://localhost:4173';

test('probes pass in the browser and the report is saved', async ({ page, browserName }) => {
  // Serve package files on a localhost origin without running a server.
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ path: join(packageRoot, new URL(route.request().url()).pathname) }),
  );
  await page.goto(`${ORIGIN}/browser/index.html`);
  const handle = await page.waitForFunction(
    () => (window as unknown as { __probeReport?: ProbeReport }).__probeReport,
  );
  const report = (await handle.jsonValue()) as ProbeReport;
  report.runtime = `${browserName} ${page.context().browser()?.version() ?? '?'}`;

  mkdirSync(join(packageRoot, 'results'), { recursive: true });
  writeFileSync(
    join(packageRoot, 'results', `${browserName}.json`),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  expect(report.results.filter((r) => !r.ok)).toEqual([]);
});
