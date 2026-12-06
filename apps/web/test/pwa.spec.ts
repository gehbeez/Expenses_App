import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import type { Page } from '@playwright/test';
import { ROOT, TYPES, expect, findFile, onboard, test } from './fixtures.ts';

// EP-031 web app: manifest, opening offline after one online visit, and the update notice.
// Service workers run only in this spec. Playwright routes a service worker's own requests in
// Chromium only, so the offline and update tests run there; Firefox and WebKit are checked by
// hand (docs/batch-4/verification.md).
test.use({ serviceWorkers: 'allow' });

/** Waits until the worker controls the page and has cached every file of the build. */
async function installed(page: Page): Promise<string> {
  const sw = await readFile(new URL('../out/sw.js', import.meta.url), 'utf8');
  const files = JSON.parse(/const FILES = (\[.*\]);/.exec(sw)![1]!) as string[];
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const keys = await caches.keys();
        const cache = keys.find((k) => k.startsWith('ep-app-'));
        return cache ? (await (await caches.open(cache)).keys()).length : 0;
      }),
    )
    .toBe(files.length);
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  return (await page.evaluate(() => caches.keys())).find((k) => k.startsWith('ep-app-'))!;
}

test('the manifest names the app and its icons, and the page links it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  const manifest = await page.evaluate(async () => {
    const m = (await (await fetch('/manifest.webmanifest')).json()) as {
      name: string;
      start_url: string;
      display: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    const statuses = await Promise.all(m.icons.map(async (i) => (await fetch(i.src)).status));
    return { ...m, statuses };
  });
  expect(manifest).toMatchObject({
    name: 'Expense Planner',
    start_url: '/',
    display: 'standalone',
  });
  expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
  expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  expect(manifest.statuses).toEqual([200, 200, 200]);
});

test('after one online visit the app opens and works offline', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'service worker requests are routed in Chromium only');
  await onboard(page, { opening: '321' });
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
  await page.goto('/more/settings/');
  await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
  await page.goto('/wallets/');
  await expect(page.getByTestId('totals')).toContainText('321.00');
  // A screen with parameters (EP-107: in the fragment) opens from the same cached file.
  await page.locator('.wallet-row[data-wallet="Cash"]').getByRole('link').click();
  await page.waitForURL(/\/wallets\/detail\/#id=/);
  await page.reload();
  await expect(page.getByTestId('balance')).toContainText('321.00');
});

test('a new version waits for Reload, then replaces the old cache', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'a local server is reachable from Chromium here');
  // A real server: the browser's update check for sw.js bypasses Playwright routing. Its
  // sw.js turns into a new build when `version` changes; every other file is the same.
  const sw = await readFile(new URL('../out/sw.js', import.meta.url), 'utf8');
  let version: string | null = null;
  const server = createServer((request, response) => {
    void (async () => {
      const { pathname } = new URL(request.url ?? '/', 'http://x');
      if (pathname === '/sw.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        response.end(
          version === null
            ? sw
            : sw.replace(/const VERSION = "[^"]+";/, `const VERSION = "${version}";`),
        );
        return;
      }
      const file = await findFile(pathname);
      const body = file ?? join(ROOT, '404.html');
      response.writeHead(file ? 200 : 404, {
        'Content-Type': TYPES[extname(body)] ?? 'application/octet-stream',
      });
      response.end(await readFile(body));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  try {
    await onboard(page, { origin });
    const first = await installed(page);
    await expect(page.getByTestId('update-notice')).toHaveCount(0);
    version = 'next-build';
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    // The new worker caches every file of the build before it waits: 1.8 to 7.5 s with six
    // browsers in parallel, under 1 s alone (EP-107 final acceptance, owner 2026-12-06).
    await expect(page.getByTestId('update-notice')).toBeVisible({ timeout: 15_000 });
    // Nothing changes until the user asks.
    expect(await page.evaluate(() => caches.keys())).toContain(first);
    // The new version takes over and the page reloads.
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Reload' }).click(),
    ]);
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['ep-app-next-build']);
    await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
    await expect(page.getByTestId('update-notice')).toHaveCount(0);
  } finally {
    // The browser can keep a connection open to this server; close() alone would wait for it.
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('S16 offers Install when the browser allows it (Chromium)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has an install prompt');
  await onboard(page);
  await page.locator('[data-tab="more"]').click();
  await page.getByRole('link', { name: 'Settings' }).click();
  // The browser decides when to offer installing; a simulated event shows the button.
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, {
      prompt: () => Promise.resolve(),
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    window.dispatchEvent(event);
  });
  await page.getByTestId('install').getByRole('button', { name: 'Install' }).click();
  await expect(page.getByTestId('install')).toContainText('The app is installed on this device.');
});
