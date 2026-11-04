import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-012: S02 dashboard. Done-when: aggregates reconcile with the ledger for the chosen range.

const NBSP = ' ';

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function addEntry(page: Page, amount: string, income = false) {
  await tab(page, 'add');
  if (income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page
    .getByLabel('Category', { exact: true })
    .selectOption({ label: income ? 'Salary' : 'Groceries' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

test('checklist steps follow the data; dismissing without a wallet shows the empty home', async ({
  page,
}) => {
  await onboard(page);
  const checklist = page.getByTestId('checklist');
  await expect(checklist).toBeVisible();
  await expect(checklist.locator('[data-step="wallet"]')).toContainText('Not done yet');
  await checklist.getByRole('button', { name: 'Hide this list' }).click();
  await expect(page.getByText('No transactions yet.')).toBeVisible();
});

test('totals reconcile with the wallet and open filtered history, offline', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await expect(page.getByTestId('checklist').locator('[data-step="wallet"]')).toContainText('Done');
  await goOffline(page);
  await addEntry(page, '50');
  await addEntry(page, '300', true);
  await tab(page, 'home');
  await expect(page.getByTestId('checklist')).toHaveCount(0);
  await expect(page.getByTestId('tile-closing')).toContainText(`SAR${NBSP}1,250.00`);
  await expect(page.getByTestId('tile-income')).toContainText(`SAR${NBSP}300.00`);
  await expect(page.getByTestId('tile-expense')).toContainText(`SAR${NBSP}50.00`);
  await expect(page.getByTestId('categories')).toContainText('Groceries');
  // The wallet's own balance says the same.
  await tab(page, 'wallets');
  await expect(page.locator('.wallet-row[data-wallet="Cash"]')).toContainText(`SAR${NBSP}1,250.00`);
  await tab(page, 'home');
  await page.getByTestId('tile-expense').click();
  await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  await expect(page.getByTestId('history-row')).toHaveCount(1);
  await expect(page.getByTestId('history-row')).toContainText('Groceries');
});

test('switches to this week and a custom range', async ({ page }) => {
  await onboard(page, { opening: '10' });
  await addEntry(page, '2');
  await tab(page, 'home');
  await page.getByLabel('Period').selectOption('week');
  await expect(page.getByTestId('tile-expense')).toContainText(`SAR${NBSP}2.00`);
  await page.getByLabel('Period').selectOption('custom');
  await page.getByLabel('From').fill('2020-01-01');
  await page.getByLabel('To').fill('2020-01-31');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByText('No income or expenses in this period.')).toBeVisible();
  await expect(page.getByTestId('tile-closing')).toContainText(`SAR${NBSP}0.00`);
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S02 (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '100' });
    await expect(page).toHaveTitle(/\S/);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByTestId('checklist').getByRole('button').click();
    await expect(page.getByTestId('tile-closing')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
