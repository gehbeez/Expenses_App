import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

type Spike = typeof import('../src/render.js');
declare global {
  interface Window {
    spike: Spike;
  }
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://localhost:4173';

test('amount parts keep their intended order in RTL and LTR layouts', async ({
  page,
  browserName,
  browser,
}) => {
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ path: join(packageRoot, new URL(route.request().url()).pathname) }),
  );
  await page.goto(`${ORIGIN}/browser/index.html`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');

  const measured = await page.evaluate(() => {
    const root = document.getElementById('root') as HTMLElement;
    const cases = window.spike.buildCases();
    window.spike.render(root, cases);
    return window.spike.measure(root, cases);
  });

  const outDir = join(packageRoot, 'results');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, `${browserName}.json`),
    `${JSON.stringify({ browser: browser.version(), measured }, null, 2)}\n`,
  );

  // Close-up evidence: negative Arabic-locale amounts in an RTL layout, all three strategies.
  await page.evaluate(() => {
    const root = document.getElementById('root') as HTMLElement;
    const keyCases = window.spike
      .buildCases()
      .filter((c) => c.container === 'rtl' && c.amount < 0 && c.locale.startsWith('ar'));
    window.spike.render(root, keyCases);
    for (const row of root.querySelectorAll<HTMLElement>('.row')) {
      row.querySelector('.label')!.textContent = `${row.dataset['case'] ?? ''}:`;
    }
  });
  await page.locator('#root').screenshot({ path: join(outDir, `${browserName}-key-rows.png`) });

  // The recommended parts strategy must render every case in its intended order.
  // Naive and <bdi>-only results are recorded for the report, not asserted.
  const partsFailures = measured
    .filter((m) => m.strategy === 'parts' && !m.ok)
    .map((m) => `${m.id}: ${m.visualOrder} (expected ${m.expectedOrder})`);
  expect(partsFailures).toEqual([]);
  // Digits read left to right. Checked for parts only: WebKit reports unreliable
  // per-character positions for unisolated mixed-direction text (screenshots show the
  // naive digits drawn correctly), so naive and <bdi> rows are recorded, not asserted.
  expect(
    measured.filter((m) => m.strategy === 'parts' && !m.digitsInOrder).map((m) => m.id),
  ).toEqual([]);
});
