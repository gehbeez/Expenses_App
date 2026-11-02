import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

type Spike = typeof import('../src/storage.js');
declare global {
  interface Window {
    spike: Spike;
  }
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dexieModule = join(
  dirname(createRequire(import.meta.url).resolve('dexie/package.json')),
  'dist/dexie.mjs',
);
const ORIGIN = 'http://localhost:4173';
const results: Record<string, unknown> = {};

/** Serves package files and Dexie on a localhost (secure-context) origin without a server. */
async function serve(context: BrowserContext): Promise<void> {
  await context.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      path: path === '/vendor/dexie.mjs' ? dexieModule : join(packageRoot, path),
    });
  });
}

async function openPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/browser/index.html`);
  await expect(page.locator('#status')).toHaveText('ready');
  return page;
}

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ context }) => {
  await serve(context);
});

test.afterAll(({ browserName }) => {
  mkdirSync(join(packageRoot, 'results'), { recursive: true });
  writeFileSync(
    join(packageRoot, 'results', `${browserName}.json`),
    `${JSON.stringify(results, null, 2)}\n`,
  );
});

test('storage manager: persist, persisted and estimate', async ({ context, browser }) => {
  results['browser'] = browser.version();
  const page = await openPage(context);
  const info = await page.evaluate(() => window.spike.storageInfo());
  results['storageInfo'] = info;
  expect(info.secureContext).toBe(true);
  expect(info.storageManager).toBe(true);
});

test('10,000 rows commit in one transaction and survive a reload', async ({ context }) => {
  const page = await openPage(context);
  const write = await page.evaluate(() => window.spike.writeRows('bulk', 10_000));
  expect(write.count).toBe(10_000);
  await page.reload();
  await expect(page.locator('#status')).toHaveText('ready');
  const read = await page.evaluate(() => window.spike.readCheck('bulk'));
  results['bulk'] = { writeMs: write.ms, readMs: read.ms, count: read.count };
  expect(read).toMatchObject({ count: 10_000, firstSeq: 0, lastSeq: 9_999 });
  // Sum of (+/-) i * 137 for i in 0..9999 with even i positive: -5000 * 137.
  expect(read.sumMinor).toBe(-685_000);
});

test('a thrown error or duplicate key rolls back the whole transaction', async ({ context }) => {
  const page = await openPage(context);
  const abort = await page.evaluate(() => window.spike.abortChecks('abort'));
  results['abort'] = abort;
  expect(abort.afterThrow).toBe(abort.before);
  expect(abort.afterDuplicate).toBe(abort.before);
  expect(abort.duplicateError).toBe('ConstraintError');
});

test('a retried put with the same key leaves one row', async ({ context }) => {
  const page = await openPage(context);
  const put = await page.evaluate(() => window.spike.idempotentPut('idem'));
  results['idempotentPut'] = put;
  expect(put.after).toBe(put.before + 1);
});

test('a schema upgrade in a second tab closes the old connection', async ({ browser }) => {
  // A persistent profile, like a real browser: Playwright's temporary WebKit profile gives
  // each page its own IndexedDB, so tabs there never share data.
  const profile = mkdtempSync(join(tmpdir(), 'ep003a-upgrade-'));
  const context = await browser.browserType().launchPersistentContext(profile);
  await serve(context);
  const tabA = await openPage(context);
  await tabA.evaluate(() => window.spike.writeRows('upgrade', 50));
  const v1 = await tabA.evaluate(() => window.spike.openVersion('upgrade', 1));
  expect(v1.verno).toBe(1);
  const tabABefore = await tabA.evaluate(() => window.spike.isOpen('upgrade', 1));

  const tabB = await openPage(context);
  const v2 = await tabB.evaluate(() => window.spike.openVersion('upgrade', 2));
  // The versionchange event reaches the other tab asynchronously.
  const readTabA = () =>
    tabA.evaluate(() => ({
      versionChanges: window.spike.versionChangeCount('upgrade'),
      stillOpen: window.spike.isOpen('upgrade', 1),
      closeEvents: window.spike.closeEventCount('upgrade'),
    }));
  const waitStarted = Date.now();
  await expect
    .poll(
      async () => {
        const state = await readTabA();
        return state.versionChanges + state.closeEvents > 0;
      },
      { timeout: 5_000 },
    )
    .toBe(true)
    .catch(() => undefined);
  const tabAState = {
    openBeforeUpgrade: tabABefore,
    ...(await readTabA()),
    waitedMs: Date.now() - waitStarted,
  };
  results['upgrade'] = { v1, v2, tabA: tabAState };
  await context.close();
  rmSync(profile, { recursive: true, force: true });
  expect(v2).toEqual({ verno: 2, count: 50, withCurrency: 50 });
  // Chromium and Firefox fire versionchange; WebKit closes the connection and Dexie fires
  // 'close' instead. Either way the old tab is disconnected and can tell the user to reload.
  expect(tabAState.versionChanges + tabAState.closeEvents).toBeGreaterThan(0);
  expect(tabAState.stillOpen).toBe(false);
});

test('data survives closing and relaunching the browser profile', async ({
  browser,
  browserName,
}) => {
  test.slow();
  const browserType = browser.browserType();
  const profile = mkdtempSync(join(tmpdir(), `ep003a-${browserName}-`));
  try {
    const first = await browserType.launchPersistentContext(profile);
    await serve(first);
    const page = await openPage(first);
    await page.evaluate(() => window.spike.writeRows('restart', 1_000));
    await first.close();

    const second = await browserType.launchPersistentContext(profile);
    await serve(second);
    const again = await openPage(second);
    const restored = await again.evaluate(() => window.spike.count('restart'));
    const info = await again.evaluate(() => window.spike.storageInfo());
    await second.close();
    results['restart'] = { restored, persistedAfterRestart: info.persistedAfter };
    expect(restored).toBe(1_000);
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
});

test('separate non-persistent contexts do not share data', async ({ browser }) => {
  // Closest automated stand-in for private browsing; real private windows are checked manually.
  const one = await browser.newContext();
  const two = await browser.newContext();
  await serve(one);
  await serve(two);
  const pageOne = await openPage(one);
  await pageOne.evaluate(() => window.spike.writeRows('isolated', 10));
  const pageTwo = await openPage(two);
  const seen = await pageTwo.evaluate(() => window.spike.count('isolated'));
  await one.close();
  await two.close();
  results['isolation'] = { rowsSeenByOtherContext: seen };
  expect(seen).toBe(0);
});
