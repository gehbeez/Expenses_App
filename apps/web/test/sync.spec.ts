import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { MORE_ITEMS, type Language } from '@expense-planner/ui';
import {
  expect,
  goOffline,
  onboard,
  ORIGIN,
  ROOT,
  tab,
  test,
  tr,
  pickCategory,
} from './fixtures.ts';

// EP-020 S17 Cloud and sync, and the S01 sign-in. Build with cloud configuration first:
//   pnpm build:local-cloud   (local Supabase stack values; never a cloud project)
// The default suite needs no running stack. The cloud flows run with CLOUD_E2E=1 against the
// local stack, reading codes from its mail catcher (Mailpit). Against a plain `pnpm build`
// (no cloud configuration) the sign-in form tests are skipped and the unconfigured state is
// checked instead.

const MAIL = 'http://127.0.0.1:54324';
const run = Math.random().toString(36).slice(2, 8);
const CHUNKS = join(ROOT, '_next/static/chunks');
/** Whether out/ was built with the local stack's configuration (`pnpm build:local-cloud`). */
const cloudBuild = readdirSync(CHUNKS, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.js'))
  .some((file) => readFileSync(join(CHUNKS, file), 'utf8').includes('127.0.0.1:54321'));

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
      await page.locator(`a[data-more][href="${item.path}/"]`).click();
      await expect(page.locator(`[data-screen-id="${item.screen}"]`)).toBeVisible();
    }
    await openS17(page);
    if (cloudBuild) await expect(page.getByLabel('Email')).toBeVisible();
    else await expect(page.getByText(tr('en', 'cloud.notConfigured'))).toBeVisible();
    expect(foreign).toEqual([]);
  });

  test('without cloud configuration: S17 says so and S01 offers no sign-in', async ({ page }) => {
    test.skip(cloudBuild, 'built with cloud configuration');
    await page.goto('/');
    await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
    await expect(page.getByTestId('s01-sign-in')).toHaveCount(0);
    await onboard(page);
    await openS17(page);
    await expect(page.getByText(tr('en', 'cloud.notConfigured'))).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveCount(0);
  });

  test.describe('with cloud configuration', () => {
    test.skip(!cloudBuild, 'needs `pnpm build:local-cloud`');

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

async function signIn(page: Page, email: string, language: Language = 'en') {
  await clearMail(email);
  // The stack sends one code per address per second (max_frequency).
  await page.waitForTimeout(1100);
  await page.getByLabel(tr(language, 'cloud.email')).fill(email);
  await page.getByRole('button', { name: tr(language, 'cloud.sendCode') }).click();
  await page.getByLabel(tr(language, 'cloud.code')).fill(await codeFor(email));
  await page.getByRole('button', { name: tr(language, 'cloud.verify'), exact: true }).click();
}

const waitingText = (language: Language, count: number) =>
  tr(language, 'sync.waiting').replace('{count}', String(count));

/** S17's sync card once a sync has finished with nothing left to send. */
async function expectSynced(page: Page, language: Language = 'en') {
  const card = page.getByTestId('sync-status');
  await expect(card.getByTestId('sync-waiting')).toHaveText(waitingText(language, 0), {
    timeout: 20_000,
  });
  await expect(card.getByTestId('sync-last')).not.toHaveText(tr(language, 'sync.never'));
  await expect(card.getByTestId('sync-notice')).toHaveCount(0);
}

async function addExpense(page: Page, amount: string, note: string) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, 'Groceries');
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

const STACK = 'http://127.0.0.1:54321/**';

/** A query in the local stack's database container (EP-023: account status). */
function stackSql(query: string): string {
  return execFileSync(
    'docker',
    [
      'exec',
      'supabase_db_expense-planner',
      'psql',
      '-U',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-tAc',
      query,
    ],
    { encoding: 'utf8' },
  ).trim();
}

/** Bans or unbans an account with the local stack's service role, as admin-action does. */
async function ban(id: string, on: boolean) {
  const status = JSON.parse(
    execFileSync('pnpm', ['-s', 'supabase', 'status', '-o', 'json'], {
      cwd: join(ROOT, '../../..'),
      encoding: 'utf8',
    }),
  ) as { SERVICE_ROLE_KEY: string };
  const key = status.SERVICE_ROLE_KEY;
  const response = await fetch(`http://127.0.0.1:54321/auth/v1/admin/users/${id}`, {
    method: 'PUT',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ban_duration: on ? '876000h' : 'none' }),
  });
  expect(response.ok).toBe(true);
}

test.describe('with the local stack', () => {
  test.skip(process.env['CLOUD_E2E'] !== '1', 'needs the local Supabase stack (CLOUD_E2E=1)');
  // Playwright WebKit here cannot reach a server on the host's loopback ("WebKit encountered an
  // internal error" on the first auth request), as with the other local-server specs.
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit cannot reach the local stack');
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
    await tab(page, 'wallets');
    await expect(page.locator('.wallet-row').first()).toBeVisible();
  });

  test('sign out after leaving S17 and coming back shows the sign-in form at once', async ({
    page,
  }, info) => {
    const email = `resume-${info.project.name}-${run}@example.test`;
    await onboard(page, { opening: '5' });
    await openS17(page);
    await signIn(page, email);
    await page.getByRole('button', { name: 'Link this device' }).click();
    await expect(page.getByTestId('cloud-linked')).toContainText(email);
    // Coming back opens the stored session (ResumeSession), whose result is cached.
    await tab(page, 'home');
    await openS17(page);
    await expect(page.getByTestId('cloud-sign-out')).toBeVisible();
    await page.getByTestId('cloud-sign-out').click();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(
      page.getByText(`This device is linked to ${email}.`, { exact: false }),
    ).toBeVisible();
  });

  test('S01 with an empty account signs out and says to set up first', async ({ page }, info) => {
    const email = `empty-${info.project.name}-${run}@example.test`;
    await page.goto('/');
    await page.getByTestId('s01-sign-in').click();
    await signIn(page, email);
    await expect(page.getByTestId('s01-empty-account')).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
  });

  test('AT-04: a second device replaces its data and receives the account records, then changes made offline arrive', async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const email = `two-${info.project.name}-${run}@example.test`;
    const first = await browser.newPage();
    await routeApp(first);
    await onboard(first, { opening: '5' });
    await addExpense(first, '2', 'Lunch');
    await openS17(first);
    await signIn(first, email);
    await first.getByRole('button', { name: 'Link this device' }).click();
    await expect(first.getByTestId('cloud-linked')).toBeVisible();
    // Linking uploads the existing records (D7) and syncs at once.
    await expectSynced(first);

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
    // The first sync brings the account's data: the waiting notice goes and the records appear.
    await tab(second, 'home');
    await expect(second.locator('[data-screen-id="S02"]')).toBeVisible();
    await expect(second.getByTestId('cloud-awaiting-data')).toHaveCount(0, { timeout: 20_000 });
    await tab(second, 'wallets');
    await expect(second.locator('.wallet-row')).toHaveCount(1);
    await expect(second.locator('.wallet-row').first()).toContainText('3.00');
    await openS17(second);
    await expectSynced(second);

    // Offline on the first device: the change waits, nothing fails, and it goes once back online.
    await first.context().route(STACK, (route) => route.abort('internetdisconnected'));
    await addExpense(first, '1', 'Coffee');
    await openS17(first);
    await expect(first.getByTestId('sync-waiting')).toHaveText(waitingText('en', 1), {
      timeout: 10_000,
    });
    await expect(first.getByTestId('sync-notice')).toHaveText(tr('en', 'sync.problem.network'));
    await first.context().unroute(STACK);
    await first.getByTestId('sync-now').click();
    await expectSynced(first);

    await second.getByTestId('sync-now').click();
    await expectSynced(second);
    await tab(second, 'wallets');
    await expect(second.locator('.wallet-row').first()).toContainText('2.00');
    await tab(first, 'wallets');
    await expect(first.locator('.wallet-row').first()).toContainText('2.00');
    await first.close();
    await second.close();
  });

  test('AT-03 (EP-022): a refused edit waits for review with the synced figures, then "Use my version" syncs', async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const email = `conflict-${info.project.name}-${run}@example.test`;
    const first = await browser.newPage();
    await routeApp(first);
    await onboard(first, { opening: '5' });
    await addExpense(first, '2', 'Lunch');
    await openS17(first);
    await signIn(first, email);
    await first.getByRole('button', { name: 'Link this device' }).click();
    await expectSynced(first);

    // A new device adopts the account from S01 (case C) and receives the expense.
    const secondContext = await browser.newContext();
    const second = await secondContext.newPage();
    await routeApp(second);
    await second.goto('/');
    await second.getByTestId('s01-sign-in').click();
    await signIn(second, email);
    await expect(second.locator('[data-screen-id="S02"]')).toBeVisible({ timeout: 20_000 });
    await expect(second.getByTestId('cloud-awaiting-data')).toHaveCount(0, { timeout: 20_000 });
    // The notice check also passes before the notice first shows, so wait for the records
    // themselves before this device goes offline (EP-025: the first pull was cut off once).
    await tab(second, 'wallets');
    await expect(second.locator('.wallet-row').first()).toContainText('3.00', { timeout: 20_000 });

    const editAmount = async (page: Page, amount: string) => {
      await page.goto('/more/transactions/');
      await page.getByTestId('history-row').first().getByRole('link').click();
      await page.getByRole('link', { name: 'Edit' }).click();
      await page.getByLabel('Amount').fill(amount);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    };
    // Both devices change the same expense; the first syncs first.
    await second.context().route(STACK, (route) => route.abort('internetdisconnected'));
    await editAmount(second, '1.50');
    await editAmount(first, '1');
    await openS17(first);
    await first.getByTestId('sync-now').click();
    await expectSynced(first);

    await second.context().unroute(STACK);
    await openS17(second);
    await second.getByTestId('sync-now').click();
    await expect(second.getByTestId('sync-review')).toBeVisible({ timeout: 20_000 });
    // D1: the second device shows the synced amount, and says so on S02 and S03 (D10).
    await tab(second, 'wallets');
    await expect(second.locator('.wallet-row').first()).toContainText('4.00');
    await tab(second, 'home');
    await expect(second.getByTestId('conflict-banner')).toBeVisible();
    await second.goto('/more/transactions/');
    await expect(second.getByTestId('conflict-banner')).toBeVisible();
    await expect(second.getByTestId('conflict-mark')).toHaveCount(1);

    await openS17(second);
    await second.getByTestId('sync-review-link').click();
    const card = second.getByTestId('conflict-card');
    await expect(card).toHaveAttribute('data-kind', 'ledger');
    const amount = card.locator('[data-field="amountMinor"]');
    await expect(amount.getByTestId('conflict-synced')).toContainText('1.00');
    await expect(amount.getByTestId('conflict-mine')).toContainText('1.50');
    expect((await new AxeBuilder({ page: second }).analyze()).violations).toEqual([]);

    // The same review in Arabic: mirrored, accessible, no sideways scroll at 400 px.
    await second.setViewportSize({ width: 400, height: 800 });
    await tab(second, 'more');
    await second.getByRole('link', { name: tr('en', 'screen.S16') }).click();
    await second.getByRole('radio', { name: tr('ar', 'language.ar') }).click();
    await expect(second.locator('html')).toHaveAttribute('dir', 'rtl');
    await second.goto('/more/sync/review/');
    await expect(second.getByTestId('conflict-card')).toContainText(tr('ar', 'conflict.useMine'));
    expect((await new AxeBuilder({ page: second }).analyze()).violations).toEqual([]);
    expect(
      await second.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await second.getByTestId('conflict-use-mine').click();
    await expect(second.getByTestId('conflict-empty')).toBeVisible();

    // The resolution syncs: both devices end at 5 - 1.50.
    await openS17(second, 'ar');
    await second.getByTestId('sync-now').click();
    await expectSynced(second, 'ar');
    await first.getByTestId('sync-now').click();
    await expectSynced(first);
    for (const page of [first, second]) {
      await tab(page, 'wallets');
      await expect(page.locator('.wallet-row').first()).toContainText('3.50');
    }
    await first.close();
    await secondContext.close();
  });

  test('T5 (EP-107): records made and opened offline after a wallet page was shown online sync on reconnecting', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const email = `t5-${info.project.name}-${run}@example.test`;
    const walletLink = (name: string) =>
      page.locator(`.wallet-row[data-wallet="${name}"]`).getByRole('link');
    const heading = (name: string) => page.getByRole('heading', { level: 1, name });
    await onboard(page, { opening: '50' });
    await openS17(page);
    await signIn(page, email);
    await page.getByRole('button', { name: 'Link this device' }).click();
    await expect(page.getByTestId('cloud-linked')).toBeVisible();
    await expectSynced(page);
    // A wallet page shown online: the case that failed offline before EP-107.
    await tab(page, 'wallets');
    await walletLink('Cash').click();
    await expect(heading('Cash')).toBeVisible();

    // Real offline: the app's server and the stack answer nothing.
    await goOffline(page);
    await tab(page, 'wallets');
    await page.getByRole('link', { name: 'Add wallet' }).click();
    await page.getByLabel('Name').fill('Bank');
    await page.getByLabel('Opening balance').fill('20');
    await page.getByRole('button', { name: 'Create wallet' }).click();
    await expect(heading('Bank')).toBeVisible();
    await addExpense(page, '5', 'Offline');
    await tab(page, 'wallets');
    await walletLink('Cash').click();
    await expect(page.getByTestId('balance')).toContainText('45.00');
    await tab(page, 'wallets');
    await walletLink('Bank').click();
    await expect(page.getByTestId('balance')).toContainText('20.00');

    // Back online: everything made offline syncs, and the figures are unchanged.
    await page.context().setOffline(false);
    await openS17(page);
    await page.getByTestId('sync-now').click();
    await expectSynced(page);
    await tab(page, 'wallets');
    await expect(page.locator('.wallet-row[data-wallet="Cash"]')).toContainText('45.00');
    await expect(page.locator('.wallet-row[data-wallet="Bank"]')).toContainText('20.00');
  });

  test('EP-023 (D6): a suspended account stops syncing and signing in, keeps local data, and resumes once restored', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const email = `suspend-${info.project.name}-${run}@example.test`;
    await onboard(page, { opening: '5' });
    await openS17(page);
    await signIn(page, email);
    await page.getByRole('button', { name: 'Link this device' }).click();
    await expect(page.getByTestId('cloud-linked')).toContainText(email);
    await expectSynced(page);

    // What the admin-action function does (tested in packages/sync): status, then the ban.
    const id = stackSql(`SELECT id FROM auth.users WHERE email = '${email}'`);
    stackSql(
      `INSERT INTO admin_private.account_status (owner_id, status) VALUES ('${id}', 'suspended')`,
    );
    await ban(id, true);

    await addExpense(page, '7', 'While suspended');
    await openS17(page);
    await page.getByTestId('sync-now').click();
    const card = page.getByTestId('sync-status');
    await expect(card.getByTestId('sync-notice')).toHaveText(
      tr('en', 'sync.paused.accountSuspended'),
      { timeout: 20_000 },
    );
    await expect(card.getByTestId('sync-waiting')).not.toHaveText(waitingText('en', 0));
    // Signing in again says the account is suspended, not that the code is wrong.
    await page.getByTestId('cloud-sign-out').click();
    await expect(page.getByLabel('Email')).toBeVisible();
    await signIn(page, email);
    await expect(page.getByTestId('cloud-problem')).toHaveText(tr('en', 'cloud.problem.suspended'));
    // Local data is unchanged: the expense is still here.
    await tab(page, 'transactions');
    await expect(page.getByText('While suspended')).toBeVisible();

    stackSql(`UPDATE admin_private.account_status SET status = 'active' WHERE owner_id = '${id}'`);
    await ban(id, false);
    await openS17(page);
    await signIn(page, email);
    await expect(page.getByTestId('cloud-linked')).toBeVisible();
    await expectSynced(page);
    expect(
      stackSql(
        `SELECT count(*) FROM public.transactions WHERE owner_id = '${id}' AND data->>'note' = 'While suspended'`,
      ),
    ).toBe('1');
  });

  test('S17 sync status in Arabic: accessible, no sideways scroll', async ({ page }, info) => {
    const email = `ar-${info.project.name}-${run}@example.test`;
    await page.setViewportSize({ width: 400, height: 800 });
    await onboard(page, { language: 'ar', opening: '5' });
    await openS17(page, 'ar');
    await signIn(page, email, 'ar');
    await page.getByRole('button', { name: tr('ar', 'cloud.newCloud.action') }).click();
    await expect(page.getByTestId('cloud-linked')).toBeVisible();
    await expectSynced(page, 'ar');
    await expect(page.getByTestId('sync-now')).toHaveText(tr('ar', 'sync.now'));
    const results = await new AxeBuilder({ page }).include('[data-screen-id="S17"]').analyze();
    expect(results.violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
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
