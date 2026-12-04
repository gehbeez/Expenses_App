import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, paramOf, pickCategory, tab, test } from './fixtures.ts';

// EP-107 (ADR-046): offline moves to records that were never opened or prefetched, in real
// offline mode (the test server answers nothing once offline) and with no service worker (the
// specs block it): condition T2 and T3 of the plan (docs/architecture/ep-107-plan.md, section 6).
// PR A covers rows 1 (wallet detail) and 2 (transaction, transfer and refund detail).

const wallet = (page: Page, name: string) =>
  page.locator(`.wallet-row[data-wallet="${name}"]`).getByRole('link');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const notFound = (page: Page) => page.getByTestId('record-not-found');

async function addWallet(page: Page, name: string) {
  await tab(page, 'wallets');
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Opening balance').fill('0');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(heading(page, name)).toBeVisible();
}

async function addExpense(page: Page, amount: string) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, 'Groceries');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

/** The id in a link built by screenHref (fragment) or an older one (query string). */
async function idOf(page: Page, name: string): Promise<string> {
  const id = paramOf((await wallet(page, name).getAttribute('href')) ?? '', 'id') ?? '';
  expect(id).not.toBe('');
  return id;
}

test('links to a wallet and an entry use the fragment', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'wallets');
  await expect(wallet(page, 'Cash')).toHaveAttribute('href', /^\/wallets\/detail\/#id=/);
  await addExpense(page, '5');
  expect(new URL(page.url()).hash).toMatch(/^#type=transaction&id=/);
  expect(new URL(page.url()).search).toBe('');
});

test('T3: wallets made offline open, and moves between them go back and forward', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await goOffline(page);
  await addWallet(page, 'Bank');
  await tab(page, 'wallets');
  await wallet(page, 'Cash').click();
  await expect(heading(page, 'Cash')).toBeVisible();
  await tab(page, 'wallets');
  await wallet(page, 'Bank').click();
  await expect(heading(page, 'Bank')).toBeVisible();
  // History: … Cash, More, S06, Bank (opening Wallets goes through More).
  await page.goBack();
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(heading(page, 'Cash')).toBeVisible();
  await page.goForward();
  await page.goForward();
  await page.goForward();
  await expect(heading(page, 'Bank')).toBeVisible();
});

test('T2: after one wallet was opened online, another opens offline (AT-02 trigger)', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await addWallet(page, 'Bank');
  await goOffline(page);
  await tab(page, 'wallets');
  await wallet(page, 'Cash').click();
  await expect(heading(page, 'Cash')).toBeVisible();
  await tab(page, 'wallets');
  await wallet(page, 'Bank').click();
  await expect(heading(page, 'Bank')).toBeVisible();
});

test('T3: an expense and its refund made offline; S05 moves to the original and back', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await goOffline(page);
  await addExpense(page, '100');
  await page.getByRole('link', { name: 'Refund', exact: true }).click();
  await page.getByLabel('Amount returned to the wallet').fill('30');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('detail-amount')).toContainText('30.00');
  // A move within S05: only the parameters change.
  await page.getByRole('link', { name: 'Open original expense' }).click();
  await expect(page.getByTestId('detail-amount')).toContainText('100.00');
  await page.goBack();
  await expect(page.getByTestId('detail-amount')).toContainText('30.00');
  await page.goForward();
  await expect(page.getByTestId('detail-amount')).toContainText('100.00');
  // From S03, and the wallet balance is the ledger's (integrity).
  await tab(page, 'transactions');
  await page.getByTestId('history-row').last().getByRole('link').click();
  await expect(page.getByTestId('detail-amount')).toContainText('100.00');
  await tab(page, 'wallets');
  await wallet(page, 'Cash').click();
  await expect(page.getByTestId('balance')).toContainText('430.00');
});

test.describe('full page loads', () => {
  // Playwright's WebKit drops the app's storage on a full page load (EP-010); these cases are
  // covered in Chromium and Firefox, and the offline reload by the PWA spec.
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit drops storage on a full load');

  test('an older ?id= address opens its wallet, is rewritten in place, and refreshes', async ({
    page,
  }) => {
    await onboard(page, { opening: '100' });
    await tab(page, 'wallets');
    const id = await idOf(page, 'Cash');
    await page.goto(`/wallets/detail/?id=${id}`);
    await expect(heading(page, 'Cash')).toBeVisible();
    await expect.poll(() => new URL(page.url()).hash).toBe(`#id=${id}`);
    expect(new URL(page.url()).search).toBe('');
    const length = await page.evaluate(() => window.history.length);
    await page.reload();
    await expect(heading(page, 'Cash')).toBeVisible();
    expect(await page.evaluate(() => window.history.length)).toBe(length);
    // An older S05 address too.
    await addExpense(page, '7');
    const entry = paramOf(page.url(), 'id');
    await page.goto(`/transaction/?type=transaction&id=${entry}`);
    await expect(page.getByTestId('detail-amount')).toContainText('7.00');
    await expect.poll(() => new URL(page.url()).hash).toBe(`#type=transaction&id=${entry}`);
  });

  test('a malformed or unknown id shows not found, with a way to the list', async ({ page }) => {
    await onboard(page, { opening: '100' });
    await tab(page, 'wallets');
    await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
    for (const address of [
      '/wallets/detail/#id=not-an-id',
      '/wallets/detail/#id=01a24000-0000-7000-8000-000000000000',
      '/wallets/detail/',
    ]) {
      await page.goto(address);
      await expect(notFound(page)).toContainText('This wallet no longer exists.');
    }
    for (const address of [
      '/transaction/#type=transaction&id=bad',
      '/transaction/#type=transfer&id=01a24000-0000-7000-8000-000000000000',
    ]) {
      await page.goto(address);
      await expect(notFound(page)).toContainText('This entry no longer exists.');
    }
    await page.goto('/transaction/#type=refund&id=01a24000-0000-7000-8000-000000000000');
    await expect(notFound(page)).toContainText('This refund no longer exists.');
    await notFound(page).getByRole('link', { name: 'Transactions' }).click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  });

  test('a wallet of another local profile is not found in this one (isolation)', async ({
    page,
  }) => {
    await onboard(page, { opening: '100' });
    await tab(page, 'wallets');
    const id = await idOf(page, 'Cash');
    // Another profile's database on this device, holding a wallet with an id of its own.
    const other = '01a24000-0000-7000-8000-0000000000aa';
    await page.evaluate(
      async ({ from, copy }) => {
        const open = (name: string, upgrade?: (db: IDBDatabase) => void) =>
          new Promise<IDBDatabase>((resolve, reject) => {
            const request = upgrade ? indexedDB.open(name, 1) : indexedDB.open(name);
            if (upgrade) request.onupgradeneeded = () => upgrade(request.result);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(new Error('cannot open'));
          });
        const profile = String(window.localStorage.getItem('ep.activeProfileId'));
        const mine = await open(`expense-planner-${profile}`);
        const row = await new Promise<Record<string, unknown>>((resolve, reject) => {
          const get = mine.transaction('wallets').objectStore('wallets').get(from);
          get.onsuccess = () => resolve(get.result as Record<string, unknown>);
          get.onerror = () => reject(new Error('cannot read'));
        });
        const theirs = await open('expense-planner-01a24000-0000-7000-8000-0000000000bb', (db) =>
          db.createObjectStore('wallets', { keyPath: 'id' }),
        );
        await new Promise<void>((resolve, reject) => {
          const tx = theirs.transaction('wallets', 'readwrite');
          tx.objectStore('wallets').put({ ...row, id: copy, name: 'Theirs' });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(new Error('cannot write'));
        });
      },
      { from: id, copy: other },
    );
    await page.goto(`/wallets/detail/#id=${other}`);
    await expect(notFound(page)).toContainText('This wallet no longer exists.');
    await expect(page.getByText('Theirs')).toHaveCount(0);
  });
});

test('a deleted wallet is not found when its address comes back (back button, offline)', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await addWallet(page, 'Spare');
  await goOffline(page);
  await page.getByRole('button', { name: 'Delete wallet' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete wallet' }).click();
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  await page.goBack();
  await expect(notFound(page)).toContainText('This wallet no longer exists.');
});

test('skip link: moves focus and keeps the address', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'wallets');
  await wallet(page, 'Cash').click();
  await expect(heading(page, 'Cash')).toBeVisible();
  const before = page.url();
  await page.locator('.skip-link').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  expect(page.url()).toBe(before);
  await expect(heading(page, 'Cash')).toBeVisible();
});

test('speed: 20 offline moves between two wallets (measured, reported)', async ({ page }, info) => {
  test.setTimeout(120_000);
  await onboard(page, { opening: '100' });
  await goOffline(page);
  await addWallet(page, 'Bank');
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const name = i % 2 === 0 ? 'Cash' : 'Bank';
    await tab(page, 'wallets');
    const start = Date.now();
    await wallet(page, name).click();
    await expect(heading(page, name)).toBeVisible();
    times.push(Date.now() - start);
  }
  times.sort((a, b) => a - b);
  const result = `median ${times[10]} ms, p95 ${times[18]} ms, max ${times[19]} ms`;
  info.annotations.push({ type: 'offline move', description: result });
  console.log(`[${info.project.name}] offline move: ${result}`);
});
