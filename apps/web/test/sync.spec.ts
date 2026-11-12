import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { MORE_ITEMS, type Language } from '@expense-planner/ui';
import { ORIGIN, expect, onboard, test, tr } from './fixtures.ts';

// EP-020 S17 Cloud and sync, and the S01 sign-in. Build with cloud configuration first:
//   pnpm build:local-cloud   (local Supabase stack values; never a cloud project)
// The default suite needs no running stack. The cloud flows run with CLOUD_E2E=1 against the
// local stack, reading codes from its mail catcher (Mailpit).

const MAIL = 'http://127.0.0.1:54324';
const run = Math.random().toString(36).slice(2, 8);

async function tab(page: Page, id: 'home' | 'add' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function openS17(page: Page, language: Language = 'en') {
  await tab(page, 'more');
  await page.getByRole('link', { name: tr(language, 'screen.S16') }).click();
  await page.getByRole('link', { name: tr(language, 'screen.S17') }).click();
  await expect(page.locator('[data-screen-id="S17"]')).toBeVisible();
}

test.describe('no account (AT-10)', () => {
  test('onboarding and every More screen, S17 included, make no request off this origin', async ({
    page,
  }) => {
    const foreign: string[] = [];
    page.on('request', (request) => {
      if (!request.url().startsWith(ORIGIN)) foreign.push(request.url());
    });
    await onboard(page, { opening: '5' });
    for (const item of MORE_ITEMS) {
      await tab(page, 'more');
      await page.locator(`a.menu-link[href="${item.path}/"]`).click();
      await expect(page.locator(`[data-screen-id="${item.screen}"]`)).toBeVisible();
    }
    await openS17(page);
    await expect(page.getByLabel('Email')).toBeVisible();
    expect(foreign).toEqual([]);
  });

  for (const language of ['en', 'ar'] as const) {
    test(`S17 signed out in ${language}: email form, accessible, no sideways scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 400, height: 800 });
      await onboard(page, { language });
      await openS17(page, language);
      await expect(page.getByText(tr(language, 'cloud.intro'))).toBeVisible();
      await expect(
        page.getByRole('button', { name: tr(language, 'cloud.sendCode') }),
      ).toBeVisible();
      const results = await new AxeBuilder({ page }).include('[data-screen-id="S17"]').analyze();
      expect(results.violations).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    });
  }

  test('a bad email is caught before any request', async ({ page }) => {
    const foreign: string[] = [];
    page.on('request', (request) => {
      if (!request.url().startsWith(ORIGIN)) foreign.push(request.url());
    });
    await onboard(page);
    await openS17(page);
    await page.getByLabel('Email').fill('not an email');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByTestId('cloud-problem')).toHaveText(tr('en', 'cloud.problem.email'));
    expect(foreign).toEqual([]);
  });

  test('S01 offers sign-in next to restore; local setup never needs it', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('s01-sign-in')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Against the local Supabase stack (CLOUD_E2E=1).
// ---------------------------------------------------------------------------

async function codeFor(email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = (await (
      await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json()) as { messages: { ID: string }[] };
    const latest = search.messages[0];
    if (latest) {
      const message = (await (await fetch(`${MAIL}/api/v1/message/${latest.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(message.Text)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no code for ${email}`);
}

async function clearMail(email: string) {
  await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, {
    method: 'DELETE',
  });
}

async function signIn(page: Page, email: string) {
  await clearMail(email);
  // The stack sends one code per address per second (max_frequency).
  await page.waitForTimeout(1100);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test.describe('with the local stack', () => {
  test.skip(process.env['CLOUD_E2E'] !== '1', 'needs the local Supabase stack (CLOUD_E2E=1)');
  test.describe.configure({ mode: 'serial' });

  test('link, sign out, sign in again, then delete cloud data; local data stays', async ({
    page,
  }, info) => {
    const email = `web-${info.project.name}-${run}@example.test`;
    await onboard(page, { opening: '5' });
    await openS17(page);
    await signIn(page, email);
    await expect(page.getByTestId('cloud-newCloud')).toBeVisible();
    await page.getByRole('button', { name: 'Link this device' }).click();
    await expect(page.getByTestId('cloud-linked')).toContainText(email);
    await page.getByTestId('cloud-sign-out').click();
    await expect(
      page.getByText(`This device is linked to ${email}.`, { exact: false }),
    ).toBeVisible();
    await signIn(page, email);
    await expect(page.getByTestId('cloud-linked')).toBeVisible();
    const deleteCard = page.getByTestId('cloud-delete');
    await deleteCard.getByRole('button', { name: 'Delete cloud data' }).click();
    await expect(deleteCard.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
    await deleteCard.getByRole('checkbox').check();
    await deleteCard.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByText(tr('en', 'cloud.intro'))).toBeVisible();
    // Local data stays: the wallet from onboarding is still there.
    await page.locator('[data-tab="wallets"]').click();
    await expect(page.locator('.wallet-row').first()).toBeVisible();
  });

  test('S01 with an empty account signs out and says to set up first', async ({ page }, info) => {
    const email = `empty-${info.project.name}-${run}@example.test`;
    await page.goto('/');
    await page.getByTestId('s01-sign-in').click();
    await signIn(page, email);
    await expect(page.getByTestId('s01-empty-account')).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
  });

  test('a second device with records: replacing needs a checked backup, then data is awaited', async ({
    browser,
  }, info) => {
    const email = `two-${info.project.name}-${run}@example.test`;
    const first = await browser.newPage();
    await routeApp(first);
    await onboard(first, { opening: '5' });
    await openS17(first);
    await signIn(first, email);
    await first.getByRole('button', { name: 'Link this device' }).click();
    await expect(first.getByTestId('cloud-linked')).toBeVisible();

    // D: a device with records must make a backup that is checked before replacing.
    const second = await browser.newPage();
    await routeApp(second);
    await onboard(second, { opening: '7' });
    await openS17(second);
    await signIn(second, email);
    const conflict = second.getByTestId('cloud-conflict');
    await expect(conflict).toBeVisible();
    await conflict.getByRole('button', { name: "Replace this device's data" }).click();
    await expect(conflict.getByRole('button', { name: 'Replace', exact: true })).toHaveCount(0);
    await conflict.getByLabel('Backup passphrase').fill('correct horse 10');
    const download = second.waitForEvent('download');
    await conflict.getByRole('button', { name: 'Make and check backup' }).click();
    await download;
    await expect(second.getByTestId('replace-verified')).toBeVisible();
    await expect(conflict.getByRole('button', { name: 'Replace', exact: true })).toBeDisabled();
    await conflict.getByRole('checkbox').check();
    await conflict.getByRole('button', { name: 'Replace', exact: true }).click();
    // Adopted: S02 says the account's data has not arrived; categories wait for it.
    await tab(second, 'home');
    await expect(second.getByTestId('cloud-awaiting-data')).toBeVisible();
    await tab(second, 'more');
    await second.getByRole('link', { name: 'Categories' }).click();
    await expect(second.getByTestId('cloud-awaiting-data')).toBeVisible();
    await first.close();
    await second.close();
  });
});

/** A page opened by hand needs the same routing as the fixture's. */
async function routeApp(page: Page) {
  const { findFile, TYPES } = await import('./fixtures.ts');
  const { readFile } = await import('node:fs/promises');
  const { extname } = await import('node:path');
  await page.context().route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const file = (await findFile(url.pathname)) ?? (await findFile('/404.html'));
    if (!file) return route.fulfill({ status: 404 });
    await route.fulfill({
      status: 200,
      contentType: TYPES[extname(file)] ?? 'application/octet-stream',
      body: await readFile(file),
    });
  });
}
