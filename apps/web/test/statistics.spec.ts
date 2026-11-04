import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-014: S10 statistics. Done-when: daily/monthly summaries reconcile with transaction
// queries (S03 with the same filters).

const NBSP = ' ';

async function tab(page: Page, id: 'home' | 'budget' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function addEntry(page: Page, amount: string, category: string, income = false) {
  await tab(page, 'add');
  if (income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: category });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

async function openStatistics(page: Page, name = 'Statistics') {
  await tab(page, 'more');
  await page.getByRole('link', { name }).click();
  await expect(page.locator('[data-screen-id="S10"]')).toBeVisible();
}

test('rankings, averages and trend reconcile with history, offline', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await openStatistics(page);
  await goOffline(page);
  await addEntry(page, '30', 'Groceries');
  await addEntry(page, '20', 'Transport');
  await addEntry(page, '12.50', 'Groceries');
  await addEntry(page, '400', 'Salary', true);
  await openStatistics(page);
  await expect(page.getByTestId('stats-expense')).toContainText(`SAR${NBSP}62.50`);
  await expect(page.getByTestId('stats-income')).toContainText(`SAR${NBSP}400.00`);
  await expect(page.getByTestId('stats-net')).toContainText(`SAR${NBSP}337.50`);
  const ranking = page.getByTestId('ranking-expense');
  await expect(ranking.locator('li').first()).toHaveAttribute('data-category', 'Groceries');
  // One covered day (the wallet opened today): the daily average equals the total.
  await expect(page.getByTestId('avg-daily')).toContainText(/Expenses: \S*SAR\S*\s\S*62\.50/);
  await expect(page.getByTestId('stats-trend').locator('li')).toHaveCount(1);
  // The Groceries row opens S03 with the same filters and the same total.
  await ranking.getByRole('link', { name: /Groceries/ }).click();
  await expect(page.getByTestId('history-row')).toHaveCount(2);
  await expect(page.locator('.day-totals')).toContainText(`SAR${NBSP}42.50`);
});

test('filters by category and changes the grouping', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await addEntry(page, '30', 'Groceries');
  await addEntry(page, '20', 'Transport');
  await openStatistics(page);
  await page.getByText('Filters', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Transport', exact: true }).check();
  await expect(page.getByTestId('stats-expense')).toContainText(`SAR${NBSP}20.00`);
  await page.getByLabel('Group by').selectOption('month');
  await expect(page.getByTestId('stats-trend').locator('li')).toHaveCount(1);
  await page.getByLabel('Period').selectOption('thisYear');
  await expect(page.getByTestId('stats-expense')).toContainText(`SAR${NBSP}20.00`);
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S10 (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '100' });
    await openStatistics(page, language === 'en' ? 'Statistics' : 'الإحصائيات');
    await expect(page).toHaveTitle(/\S/);
    await expect(page.getByTestId('stats-averages')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
