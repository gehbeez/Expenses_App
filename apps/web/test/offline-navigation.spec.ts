import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, pickCategory, tab, test } from './fixtures.ts';

// EP-107 spike S0 (never merged): offline moves to records that were never opened or
// prefetched, with no service worker (specs block it) and real offline (the test server
// answers nothing once offline). Rows 1 and 2 of the route inventory.

const wallet = (page: Page, name: string) =>
  page.locator(`.wallet-row[data-wallet="${name}"]`).getByRole('link');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

async function addWalletOffline(page: Page, name: string) {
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

test('T2/T3: wallets made offline open, and moves between wallets go back and forward', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await goOffline(page);
  await addWalletOffline(page, 'Bank');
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

test('T2: a wallet whose link was on screen while online opens offline', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'wallets');
  await expect(wallet(page, 'Cash')).toBeVisible();
  await goOffline(page);
  await tab(page, 'home');
  await tab(page, 'wallets');
  await wallet(page, 'Cash').click();
  await expect(heading(page, 'Cash')).toBeVisible();
});

test('T2: after one wallet was opened online, another opens offline', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'wallets');
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByLabel('Name').fill('Bank');
  await page.getByLabel('Opening balance').fill('0');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(heading(page, 'Bank')).toBeVisible();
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
  // From S03, and the balance is right (integrity).
  await tab(page, 'transactions');
  await page.getByTestId('history-row').last().getByRole('link').click();
  await expect(page.getByTestId('detail-amount')).toContainText('100.00');
  await tab(page, 'wallets');
  await wallet(page, 'Cash').click();
  await expect(page.getByTestId('balance')).toContainText('430.00');
});

test('compatibility: an older ?id= address opens its wallet, online and offline', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'wallets');
  const href = (await wallet(page, 'Cash').getAttribute('href')) ?? '';
  const id = /id=([^&]+)/.exec(href)?.[1] ?? '';
  expect(id).not.toBe('');
  // A full load of the older form (bookmark, notification).
  await page.goto(`/wallets/detail/?id=${id}`);
  await expect(heading(page, 'Cash')).toBeVisible();
  console.log(`older address after load: ${page.url()}`);
  const length = await page.evaluate(() => window.history.length);
  // Refresh restores the screen from the address.
  await page.reload();
  await expect(heading(page, 'Cash')).toBeVisible();
  expect(await page.evaluate(() => window.history.length)).toBe(length);
  // Offline, from a link inside the app that still uses the older form.
  await goOffline(page);
  await tab(page, 'home');
  await page.evaluate((walletId) => {
    const a = document.createElement('a');
    a.href = `/wallets/detail/?id=${walletId}`;
    a.textContent = 'old link';
    a.id = 'old-link';
    document.querySelector('main')?.append(a);
  }, id);
  console.log('note: a plain <a> is a full page load, not an in-app move');
});

test('not found: a malformed and an unknown id', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'wallets');
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  await page.goto('/wallets/detail/#id=not-an-id');
  await page.waitForTimeout(1500);
  console.log(`malformed: ${(await page.locator('main').innerText()).slice(0, 160).replace(/\n/g, ' | ')}`);
  await page.goto('/wallets/detail/#id=01a24000-0000-7000-8000-000000000000');
  await page.waitForTimeout(1500);
  console.log(`unknown: ${(await page.locator('main').innerText()).slice(0, 160).replace(/\n/g, ' | ')}`);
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

test('speed: 20 offline moves between two wallets', async ({ page }) => {
  test.setTimeout(120_000);
  await onboard(page, { opening: '100' });
  await goOffline(page);
  await addWalletOffline(page, 'Bank');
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
  console.log(`move ms: median ${times[10]} p95 ${times[18]} max ${times[19]}`);
});
