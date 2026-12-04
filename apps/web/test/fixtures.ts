import { readFileSync, readdirSync } from 'node:fs';
import { appendFile, readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';
import { translate, type Language, type MessageKey } from '@expense-planner/ui';
import { APP_ROUTES } from '../src/routes.ts';

// Serves the static export (out/) on http://localhost through Playwright routing, as in the
// EP-003a spikes: WebKit here cannot reach a local Node HTTP server. Same files a browser
// would load from a static host.
export const ROOT = fileURLToPath(new URL('../out/', import.meta.url));
export const ORIGIN = 'http://localhost';

export const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

export async function findFile(pathname: string): Promise<string | null> {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  for (const candidate of [safe, join(safe, 'index.html')]) {
    const file = join(ROOT, candidate);
    if (!file.startsWith(ROOT)) return null;
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return file;
  }
  return null;
}

/** Route files of each screen that arrived since the last full page load (per page). */
const prefetched = new WeakMap<Page, Set<string>>();
/** Script chunks that arrived since the last full page load (per page). */
const loadedChunks = new WeakMap<Page, Set<string>>();

let screenChunks: readonly string[] | null = null;
/**
 * The script chunks every screen of APP_ROUTES needs, from their route files in out/. Next.js
 * fetches them after a screen's route files, so a screen whose chunks have not arrived cannot
 * open offline without the service worker; they are part of the application's resources.
 */
function chunksOfScreens(): readonly string[] {
  if (screenChunks) return screenChunks;
  const found = new Set<string>();
  for (const route of APP_ROUTES) {
    const dir = join(ROOT, route);
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('__PAGE__.txt')) continue;
      const text = readFileSync(join(dir, name), 'utf8');
      for (const m of text.matchAll(/static\/chunks\/([\w.~-]+\.js)/g)) found.add(m[1]!);
    }
  }
  screenChunks = [...found];
  return screenChunks;
}

export const test = base.extend({
  page: async ({ page }, use) => {
    const seen = new Set<string>();
    prefetched.set(page, seen);
    page.on('domcontentloaded', () => seen.clear());
    const chunks = new Set<string>();
    loadedChunks.set(page, chunks);
    // A full page load starts the app's scripts afresh (routing turns the HTTP cache off).
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) chunks.clear();
    });
    page.on('response', (response) => {
      const { pathname } = new URL(response.url());
      if (response.ok() && pathname.includes('__PAGE__')) seen.add(pathname);
      const chunk = /\/_next\/static\/chunks\/([\w.~-]+\.js)$/.exec(pathname)?.[1];
      if (response.ok() && chunk) chunks.add(chunk);
    });
    // EP-025 security review (D7): with CONSOLE_LOG=<file>, every browser console message of
    // the run is appended to that file, to check that no amount, note or email is logged.
    const consoleLog = process.env['CONSOLE_LOG'];
    if (consoleLog) {
      page.on('console', (message) => {
        void appendFile(consoleLog, `${JSON.stringify([message.type(), message.text()])}\n`);
      });
      page.on('pageerror', (error) => {
        void appendFile(consoleLog, `${JSON.stringify(['pageerror', error.message])}\n`);
      });
    }
    await use(page);
  },
  context: async ({ context }, use) => {
    // EP-107 (D5): real offline. Playwright's routing keeps answering after setOffline(true) in
    // Chromium and WebKit, which hid offline failures that Firefox showed. While the context is
    // offline, the test server answers nothing, as a lost network would.
    let offline = false;
    const setOffline = context.setOffline.bind(context);
    context.setOffline = async (value: boolean) => {
      offline = value;
      await setOffline(value);
    };
    await context.route(`${ORIGIN}/**`, async (route) => {
      if (offline) {
        await route.abort('internetdisconnected');
        return;
      }
      const file = await findFile(new URL(route.request().url()).pathname);
      const body = file ?? join(ROOT, '404.html');
      await route.fulfill({
        status: file ? 200 : 404,
        contentType: TYPES[extname(body)] ?? 'application/octet-stream',
        body: await readFile(body),
      });
    });
    await use(context);
  },
});

export { expect };

/**
 * Goes offline once every screen's route files and script chunks have arrived: the app's
 * resources, which offline use without the service worker assumes (EP-107, D2). Next.js
 * prefetches them after the page is idle, so `networkidle` alone can be too early (EP-011,
 * Firefox); the chunks come after the route files (EP-107 PR A, Firefox under load). Nothing
 * here waits for a record's address: records are never prefetched (D5).
 */
export async function goOffline(page: Page): Promise<void> {
  const seen = prefetched.get(page) ?? new Set<string>();
  const missing = () =>
    APP_ROUTES.filter(
      (route) =>
        ![...seen].some(
          (path) => path.startsWith(route) && !path.slice(route.length).includes('/'),
        ),
    );
  await expect.poll(missing, { timeout: 15_000 }).toEqual([]);
  const chunks = loadedChunks.get(page) ?? new Set<string>();
  await expect
    .poll(() => chunksOfScreens().filter((chunk) => !chunks.has(chunk)), { timeout: 15_000 })
    .toEqual([]);
  await page.context().setOffline(true);
}

export const tr = (language: Language, key: MessageKey) => translate(language, key);

/**
 * A parameter of an app address, in the fragment form of EP-107 (`/wallets/detail/#id=…`) or
 * the older query form (`?id=…`), so tests do not depend on where screens keep them.
 */
export function paramOf(address: string, name: string): string | null {
  const url = new URL(address, ORIGIN);
  const fragment = url.hash.slice(1);
  return new URLSearchParams(fragment.includes('=') ? fragment : url.search.slice(1)).get(name);
}

export interface OnboardOptions {
  language?: Language;
  name?: string;
  /** Opening balance to create the first wallet with; omit to skip the wallet step. */
  opening?: string;
  /** Another server than the routed http://localhost, such as a real one (EP-031). */
  origin?: string;
}

/** Completes S01 from a fresh browser context and lands on Home (S02). */
export async function onboard(page: Page, options: OnboardOptions = {}): Promise<void> {
  const language = options.language ?? 'en';
  await page.goto(options.origin ? `${options.origin}/` : '/');
  await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
  if (language === 'ar') await page.getByRole('radio', { name: 'العربية' }).click();
  await page.getByRole('button', { name: tr(language, 'common.continue') }).click();
  if (options.name) await page.getByLabel(tr(language, 'onboarding.name')).fill(options.name);
  await page.getByRole('button', { name: tr(language, 'common.continue') }).click();
  await page.getByRole('button', { name: tr(language, 'onboarding.continueOffline') }).click();
  await expect(
    page.getByRole('heading', { name: tr(language, 'onboarding.wallet.title') }),
  ).toBeVisible();
  if (options.opening === undefined) {
    await page.getByRole('button', { name: tr(language, 'onboarding.skip') }).click();
  } else {
    await page.getByLabel(tr(language, 'onboarding.wallet.opening')).fill(options.opening);
    await page.getByRole('button', { name: tr(language, 'onboarding.wallet.create') }).click();
  }
  await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
}

export type TabTarget = 'home' | 'transactions' | 'add' | 'budget' | 'more' | 'wallets';

/**
 * Opens a tab of the bar (R4: Home, Transactions, Add, Budgets, More). Wallets are no longer a
 * tab: `'wallets'` opens them from the More hub, by in-app links only (WebKit drops storage on
 * a full page load here).
 */
export async function tab(page: Page, id: TabTarget): Promise<void> {
  if (id === 'wallets') {
    await page.locator('[data-tab="more"]').click();
    await page.locator('[data-more="S06"]').click();
    return;
  }
  await page.locator(`[data-tab="${id}"]`).click();
}

/** S16 sub-pages (Batch 2, B2-2), by the test id of their row on the Settings list. */
export type SettingsPage = 'lock' | 'csv' | 'backup' | 'storage' | 'privacy' | 'reset';

/**
 * Opens S16 Settings from More, then one of its sub-pages when `sub` is given; in-app links
 * only (WebKit drops storage on a full page load here).
 */
export async function openSettings(page: Page, sub?: SettingsPage): Promise<void> {
  await page.locator('[data-tab="more"]').click();
  await page.locator('[data-more="S16"]').click();
  await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
  if (sub === undefined) return;
  await page.getByTestId(`settings-${sub}`).click();
  await expect(page.locator('[data-screen-id="S16"] .back-link')).toBeVisible();
}

// Phase 2D: S04 picks its wallet and category in a sheet (P2-1), not in a native select.
const openSheet = (page: Page) => page.locator('dialog.sheet[open]');

/**
 * Chooses a category on S04 through its tree picker: searches for `name` and picks the row
 * with exactly that name (a subcategory too). Null picks the first category offered. `field`
 * names another form's picker (`refund-category`).
 */
export async function pickCategory(
  page: Page,
  name: string | null,
  field = 'tx-category',
): Promise<void> {
  await page.locator(`main #${field}`).click();
  const sheet = openSheet(page);
  await expect(sheet).toBeVisible();
  if (name === null) {
    await sheet.locator('.tree-option:not([disabled])').first().click();
  } else {
    await sheet.locator('.search-bar-input').fill(name);
    await sheet
      .locator(`.tree-option:has(.tree-label:text-is(${JSON.stringify(name)}))`)
      .first()
      .click();
  }
  await expect(sheet).toHaveCount(0);
}

/**
 * Chooses a wallet on S04 (`tx-wallet`, or `tx-destination` for a transfer's "To wallet"), or
 * on another form by its picker's id (`refund-wallet`).
 * `label` is the wallet's name, optionally with its currency as the old select showed it,
 * e.g. "Cash (SAR)".
 */
export async function pickWallet(page: Page, label: string, field = 'tx-wallet'): Promise<void> {
  const name = label.replace(/ \([A-Z]{3}\)$/, '');
  await page.locator(`main #${field}`).click();
  const sheet = openSheet(page);
  await expect(sheet).toBeVisible();
  await sheet.locator(`.choice-row:has(.choice-name:text-is(${JSON.stringify(name)}))`).click();
  await expect(sheet).toHaveCount(0);
}

/** Opens S04's "More details" (priority, person, exclude from balance) if it is closed. */
export async function moreDetails(page: Page): Promise<void> {
  const details = page.locator('main details.more-details');
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
}

/** S09 (Batch 1, D2): ticks budget categories in the tree picker's sheet, then Done. */
export async function chooseBudgetCategories(page: Page, names: readonly string[]): Promise<void> {
  await page.locator('main #budget-categories').click();
  const sheet = page.locator('dialog.sheet[open]');
  for (const name of names) {
    await sheet.locator('.search-bar-input').fill(name);
    await sheet.getByRole('checkbox', { name, exact: true }).check();
  }
  await sheet.getByRole('button', { name: /^(Done|تم)$/ }).click();
  await expect(sheet).toHaveCount(0);
}
