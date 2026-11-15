/* global process, console, fetch, setTimeout */
// EP-025 (D3): AT-04 and AT-03 across platforms. One account on the local Supabase stack, used
// by the web app (Chromium, Playwright) and the Android app (emulator, Maestro) in turn:
//
//   1. Android: a new profile (25 SAR, a 4 SAR expense) links to the account and syncs.
//   2. Web: a new browser profile signs in from S01 and adopts the account (case C). It shows
//      the wallet at 21.00 and the expense once (AT-04). Offline, it edits the expense to 3.00.
//   3. Android: offline, edits the same expense to 2.50, reconnects and syncs first.
//   4. Web: reconnects; the edit is held for review with the synced 2.50 beside its 3.00
//      (AT-03: no silent overwrite). "Use my version" syncs 3.00.
//   5. Android: syncs and shows 22.00 and one expense of 3.00, with nothing to review.
//   6. Server: one active expense of 3.00, and the wallet's entries add up to 22.00.
//
// Needs: `pnpm supabase start`; `pnpm --filter @expense-planner/web build:local-cloud`; the
// emulator running a release build made with apps/mobile/.env.local. Local stack only.
//
//   node scripts/e2e-cross-platform.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(join(REPO, 'apps/web/package.json'));
const { chromium, expect } = require('@playwright/test');

const OUT = join(REPO, 'apps/web/out');
const STACK = 'http://127.0.0.1:54321';
const MAIL = 'http://127.0.0.1:54324';
const EMAIL = `xplat-${Date.now()}@example.test`;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

const status = JSON.parse(
  execFileSync('pnpm', ['-s', 'supabase', 'status', '-o', 'json'], { cwd: REPO, encoding: 'utf8' }),
);
const SERVICE_KEY = status.SERVICE_ROLE_KEY;

const step = (text) => console.log(`\n== ${text}`);

function android(flow) {
  // The emulator crashes at times (risks, plan section 5): check it first.
  if (!execFileSync('adb', ['devices'], { encoding: 'utf8' }).includes('emulator')) {
    throw new Error('no emulator: start it and rerun');
  }
  const run = spawnSync(
    `${homedir()}/.maestro/bin/maestro`,
    ['test', '-e', `EMAIL=${EMAIL}`, `apps/mobile/e2e/cross-platform/${flow}.yaml`],
    { cwd: REPO, stdio: 'inherit' },
  );
  if (run.status !== 0) throw new Error(`Maestro ${flow} failed (exit ${run.status})`);
}

async function findFile(pathname) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  for (const candidate of [safe, join(safe, 'index.html')]) {
    const file = join(OUT, candidate);
    if (!file.startsWith(OUT)) return null;
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return file;
  }
  return null;
}

async function codeFor(email) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = await (
      await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json();
    const latest = search.messages[0];
    if (latest) {
      const message = await (await fetch(`${MAIL}/api/v1/message/${latest.ID}`)).json();
      const code = /\b(\d{6})\b/.exec(message.Text)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no code for ${email}`);
}

async function rest(path) {
  const response = await fetch(`${STACK}/rest/v1/${path}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

async function expectSynced(page) {
  const card = page.getByTestId('sync-status');
  await expect(card.getByTestId('sync-waiting')).toHaveText('Waiting to sync: 0', {
    timeout: 30_000,
  });
  await expect(card.getByTestId('sync-notice')).toHaveCount(0);
}

async function openS17(page) {
  await page.locator('[data-tab="more"]').click();
  await page.locator('a.menu-link[href^="/more/sync"]').click();
  await expect(page.locator('[data-screen-id="S17"]')).toBeVisible();
}

step(`1. Android links a new profile to ${EMAIL}`);
android('android-link');

step('2. Web adopts the account (AT-04), then edits the expense offline');
const browser = await chromium.launch({
  // The routed http://localhost origin reaches the loopback stack (as CLOUD_E2E=1 does).
  args: [
    '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults',
  ],
});
let failed = false;
let page = null;
try {
  const context = await browser.newContext({
    baseURL: 'http://localhost',
    serviceWorkers: 'block',
  });
  await context.route('http://localhost/**', async (route) => {
    const file = await findFile(new URL(route.request().url()).pathname);
    const body = file ?? join(OUT, '404.html');
    await route.fulfill({
      status: file ? 200 : 404,
      contentType: TYPES[extname(body)] ?? 'application/octet-stream',
      body: await readFile(body),
    });
  });
  page = await context.newPage();
  await page.goto('/');
  await page.getByTestId('s01-sign-in').click();
  await page.getByLabel('Email').fill(EMAIL);
  // Android's sign-in code is still in the mail catcher: clear it so the new one is read.
  await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${EMAIL}`)}`, {
    method: 'DELETE',
  });
  await page.waitForTimeout(1100); // One code per address per second on the stack.
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill(await codeFor(EMAIL));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('[data-screen-id="S02"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('cloud-awaiting-data')).toHaveCount(0, { timeout: 30_000 });
  await page.locator('[data-tab="wallets"]').click();
  await expect(page.locator('.wallet-row')).toHaveCount(1);
  await expect(page.locator('.wallet-row').first()).toContainText('21.00');
  await page.goto('/more/transactions/');
  await expect(page.getByTestId('history-row')).toHaveCount(1);
  await expect(page.getByTestId('history-row')).toContainText('4.00');
  console.log('AT-04: web shows the Android records once, with the same balance (21.00)');

  await context.route(`${STACK}/**`, (route) => route.abort('internetdisconnected'));
  await page.getByTestId('history-row').getByRole('link').click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Amount').fill('3');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  step('3. Android edits the same expense offline, reconnects and syncs first');
  android('android-edit');

  step('4. Web reconnects: the conflict is held for review (AT-03), then "Use my version"');
  await context.unroute(`${STACK}/**`);
  await openS17(page);
  await page.getByTestId('sync-now').click();
  await expect(page.getByTestId('sync-review')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('sync-review-link').click();
  const card = page.getByTestId('conflict-card');
  await expect(card).toHaveCount(1);
  const amount = card.locator('[data-field="amountMinor"]');
  await expect(amount.getByTestId('conflict-synced')).toContainText('2.50');
  await expect(amount.getByTestId('conflict-mine')).toContainText('3.00');
  console.log('AT-03: the web edit was not applied over the Android one; both are shown');
  await page.getByTestId('conflict-use-mine').click();
  await expect(page.getByTestId('conflict-empty')).toBeVisible();
  await openS17(page);
  await page.getByTestId('sync-now').click();
  await expectSynced(page);
  await page.locator('[data-tab="wallets"]').click();
  await expect(page.locator('.wallet-row').first()).toContainText('22.00');

  step('5. Android syncs and matches');
  android('android-check');

  step('6. Server: one active expense, entries add up to the balance');
  const users = await (
    await fetch(`${STACK}/auth/v1/admin/users?per_page=1000`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    })
  ).json();
  const owner = users.users.find((u) => u.email === EMAIL).id;
  const transactions = await rest(`transactions?select=data&owner_id=eq.${owner}`);
  const active = transactions.map((t) => t.data).filter((t) => t.status === 'posted');
  const entries = (await rest(`ledger_entries?select=data&owner_id=eq.${owner}`)).map(
    (e) => e.data,
  );
  const balance = entries.reduce((sum, e) => sum + e.deltaMinor, 0);
  console.log(
    `server: ${transactions.length} transaction(s), ${active.length} posted, amount ` +
      `${active[0]?.amountMinor}; ${entries.length} entries; balance ${balance}`,
  );
  if (active.length !== 1 || active[0].amountMinor !== 300 || balance !== 2200) {
    throw new Error('server figures do not match: expected one posted 3.00 and 22.00');
  }
  console.log('\nCross-platform run passed: AT-04 and AT-03, web (Chromium) and Android');
} catch (error) {
  failed = true;
  console.error(error);
  // What the web page showed when it failed.
  if (page) {
    const shot = join(REPO, 'apps/web/test-results/cross-platform-failure.png');
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    console.error(`web page at failure (${page.url()}), screenshot ${shot}:`);
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(0, 1500),
    );
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
