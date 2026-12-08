import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, onboard, ROOT, tab, test, tr } from './fixtures.ts';

// EP-109: a new record's form keeps what was typed when a background change reads its editor
// again. The change here is a real one: a second device changes a record on the local stack, and
// this tab's own sync (every 5 minutes, EP-021 D8) pulls it while the form is open. A pull
// refreshes every screen. On `main` before EP-109 the goal, event, person and debt forms started
// again, empty, as each read made a new id that they were keyed by.
//
// Runs with CLOUD_E2E=1 against the local stack, on a `pnpm build:local-cloud` build, as sync.spec.

const MAIL = 'http://127.0.0.1:54324';
const STACK = 'http://127.0.0.1:54321';
const run = Math.random().toString(36).slice(2, 8);
const cloudBuild = readdirSync(join(ROOT, '_next/static/chunks'), {
  recursive: true,
  encoding: 'utf8',
})
  .filter((file) => file.endsWith('.js'))
  .some((file) =>
    readFileSync(join(ROOT, '_next/static/chunks', file), 'utf8').includes('127.0.0.1:54321'),
  );
const t = (key: Parameters<typeof tr>[1]) => tr('en', key);

/** The local stack's service role, for the second device only (never in the app). */
function serviceKey(): string {
  const status = JSON.parse(
    execFileSync('pnpm', ['-s', 'supabase', 'status', '-o', 'json'], {
      cwd: join(ROOT, '../../..'),
      encoding: 'utf8',
    }),
  ) as { SERVICE_ROLE_KEY: string };
  return status.SERVICE_ROLE_KEY;
}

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

/** Signs in on S17 and links this device; its records go up at once (EP-021, D7). */
async function link(page: Page, email: string) {
  await tab(page, 'more');
  await page.getByRole('link', { name: t('screen.S16') }).click();
  await page.getByRole('link', { name: t('screen.S17') }).click();
  await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, {
    method: 'DELETE',
  });
  await page.getByLabel(t('cloud.email')).fill(email);
  await page.getByRole('button', { name: t('cloud.sendCode') }).click();
  await page.getByLabel(t('cloud.code')).fill(await codeFor(email));
  await page.getByRole('button', { name: t('cloud.verify'), exact: true }).click();
  await page.getByRole('button', { name: 'Link this device' }).click();
  await expect(page.getByTestId('sync-waiting')).toHaveText(
    t('sync.waiting').replace('{count}', '0'),
    { timeout: 20_000 },
  );
}

/**
 * A second device renames a record of `table` from `from` to `to`, writing the way the sync-push
 * function does (apply_push at the current watermark, one version up), as the Android cloud flow.
 */
async function renameOnServer(
  email: string,
  table: 'wallets' | 'people',
  from: string,
  to: string,
) {
  const key = serviceKey();
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
  const { users } = (await (
    await fetch(`${STACK}/auth/v1/admin/users?per_page=1000`, { headers })
  ).json()) as { users: { id: string; email: string }[] };
  const owner = users.find((u) => u.email === email)?.id;
  if (!owner) throw new Error(`no account for ${email}`);
  const rows = (await (
    await fetch(`${STACK}/rest/v1/${table}?select=data&owner_id=eq.${owner}`, { headers })
  ).json()) as { data: { id: string; name: string; version: number } }[];
  const record = rows.map((r) => r.data).find((d) => d.name === from);
  if (!record) throw new Error(`no ${table} named ${from}`);
  const mark = (await (
    await fetch(`${STACK}/rest/v1/rpc/sync_watermark`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ owner }),
    })
  ).json()) as number;
  const next = {
    ...record,
    name: to,
    version: record.version + 1,
    updatedAt: new Date().toISOString(),
    deviceId: '00000000-0000-4000-8000-00000000d109',
  };
  const applied = (await (
    await fetch(`${STACK}/rest/v1/rpc/apply_push`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        owner,
        expected_seq: mark,
        writes: {
          records: [
            {
              table,
              id: record.id,
              version: next.version,
              baseVersion: record.version,
              data: next,
            },
          ],
          entries: [],
          revisions: [],
          processed: [],
        },
      }),
    })
  ).json()) as number;
  if (!(applied > 0)) throw new Error(`apply_push refused: ${String(applied)}`);
}

/** Sync's own 5-minute timer comes round while the form is open, and pulls what changed. */
async function nextSync(page: Page) {
  const pulled = page.waitForResponse((r) => r.url().includes('/rest/v1/rpc/pull_changes'));
  await page.clock.runFor(5 * 60 * 1000 + 1000);
  await pulled;
}

async function openMore(page: Page, screen: string) {
  await page.locator('[data-tab="more"]').click();
  await page.locator(`[data-more="${screen}"]`).click();
  await expect(page.locator(`[data-screen-id="${screen}"]`)).toBeVisible();
}

test.describe('EP-109: new-record forms through a sync pull', () => {
  test.skip(process.env['CLOUD_E2E'] !== '1', 'needs the local Supabase stack (CLOUD_E2E=1)');
  test.skip(!cloudBuild, 'needs a build with the local stack configuration (build:local-cloud)');
  // WebKit cannot reach the local stack here (sync.spec).
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit cannot reach the local stack');

  /** A fresh profile linked to its own account, with a person when `person` is given. */
  async function linked(page: Page, name: string, person?: string): Promise<string> {
    const email = `${name}-${test.info().project.name}-${run}@example.test`;
    await page.clock.install();
    await onboard(page, { opening: '500' });
    if (person) {
      await openMore(page, 'S14');
      await page.locator('main a[href="/person/edit/"]').first().click();
      await page.getByLabel(t('people.name'), { exact: true }).fill(person);
      await page.getByRole('button', { name: t('common.save'), exact: true }).click();
      await expect(page.getByRole('heading', { name: person })).toBeVisible();
    }
    await link(page, email);
    return email;
  }

  test('goal (S28): the form lists the wallets, so the renamed one shows the pull', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const email = await linked(page, 'goal');
    await openMore(page, 'S28');
    await page.locator('main a[href="/goal/edit/"]').first().click();
    await page.getByLabel(t('goal.name')).fill('Trip');
    await page.getByLabel(t('goal.target')).fill('1000');
    await renameOnServer(email, 'wallets', 'Cash', 'Cash box');
    await nextSync(page);
    await expect(page.locator('main').getByText('Cash box')).toBeVisible();
    await expect(page.getByLabel(t('goal.name'))).toHaveValue('Trip');
    await expect(page.getByLabel(t('goal.target'))).toHaveValue('1000');
    await page.locator('main').getByText('Cash box').click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Trip' })).toBeVisible();
    await openMore(page, 'S28');
    await expect(page.getByTestId('goal-row')).toHaveCount(1);
  });

  test('event (S29): the form lists people as participants', async ({ page }) => {
    test.setTimeout(90_000);
    const email = await linked(page, 'event', 'Omar');
    await openMore(page, 'S29');
    await page.locator('main a[href="/event/edit/"]').first().click();
    await page.getByLabel(t('event.name')).fill('Wedding');
    await renameOnServer(email, 'people', 'Omar', 'Omar Ali');
    await nextSync(page);
    await expect(page.locator('main').getByText('Omar Ali')).toBeVisible();
    await expect(page.getByLabel(t('event.name'))).toHaveValue('Wedding');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Wedding' })).toBeVisible();
  });

  test('debt (S15): the form offers the wallets in the debt currency', async ({ page }) => {
    test.setTimeout(90_000);
    const email = await linked(page, 'debt');
    await openMore(page, 'S15');
    await page.locator('main a[href="/debt/edit/"]').first().click();
    await page.getByLabel(t('debt.counterpartyName')).fill('Sami');
    await page.getByLabel(t('debt.amount')).fill('200');
    await renameOnServer(email, 'wallets', 'Cash', 'Cash drawer');
    await nextSync(page);
    await expect(page.locator('main option', { hasText: 'Cash drawer' })).toBeAttached();
    await expect(page.getByLabel(t('debt.counterpartyName'))).toHaveValue('Sami');
    await expect(page.getByLabel(t('debt.amount'))).toHaveValue('200');
    await page.getByRole('button', { name: t('debt.save'), exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sami' })).toBeVisible();
  });

  test('person (S14): nothing stored shows on the form, so it waits for the pull', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const email = await linked(page, 'person', 'Omar');
    await openMore(page, 'S14');
    await page.locator('main a[href="/person/edit/"]').first().click();
    await page.getByLabel(t('people.name'), { exact: true }).fill('Sara');
    await renameOnServer(email, 'people', 'Omar', 'Omar Ali');
    await nextSync(page);
    // Nothing on this form changes with the pull, so it waits for the screens to take it up;
    // before EP-109 the form started again within moments.
    await page.waitForTimeout(1500);
    await expect(page.getByLabel(t('people.name'), { exact: true })).toHaveValue('Sara');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sara' })).toBeVisible();
  });
});
