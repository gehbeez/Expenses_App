import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';
import { translate, type Language, type MessageKey } from '@expense-planner/ui';

// Serves the static export (out/) on http://localhost through Playwright routing, as in the
// EP-003a spikes: WebKit here cannot reach a local Node HTTP server. Same files a browser
// would load from a static host.
const ROOT = fileURLToPath(new URL('../out/', import.meta.url));
export const ORIGIN = 'http://localhost';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

async function findFile(pathname: string): Promise<string | null> {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  for (const candidate of [safe, join(safe, 'index.html')]) {
    const file = join(ROOT, candidate);
    if (!file.startsWith(ROOT)) return null;
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return file;
  }
  return null;
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(`${ORIGIN}/**`, async (route) => {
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

export const tr = (language: Language, key: MessageKey) => translate(language, key);

export interface OnboardOptions {
  language?: Language;
  name?: string;
  /** Opening balance to create the first wallet with; omit to skip the wallet step. */
  opening?: string;
}

/** Completes S01 from a fresh browser context and lands on Home (S02). */
export async function onboard(page: Page, options: OnboardOptions = {}): Promise<void> {
  const language = options.language ?? 'en';
  await page.goto('/');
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
