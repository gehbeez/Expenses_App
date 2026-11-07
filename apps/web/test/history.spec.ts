import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-011: S03 history and S19 filters. Done-when: pagination, date filters and empty states.
// Loaded online once (offline loading needs EP-031), then used with the network off. Moves
// use in-app links (WebKit here drops storage between page loads).

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

const s03 = (page: Page) => page.locator('[data-screen-id="S03"]');
const rows = (page: Page) => page.getByTestId('history-row');

async function openHistory(page: Page, name = 'Transactions') {
  await tab(page, 'more');
  await page.getByRole('link', { name, exact: true }).click();
  await expect(s03(page)).toBeVisible();
}

/** Local date `days` from today as YYYY-MM-DD (after the wallet's opening date). */
function dayAhead(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function addEntry(
  page: Page,
  amount: string,
  options: { days?: number; category?: string; note?: string; income?: boolean } = {},
) {
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  if (options.income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page
    .getByLabel('Category')
    .selectOption({ label: options.category ?? (options.income ? 'Salary' : 'Groceries') });
  if (options.days !== undefined) {
    await page.getByLabel('Transaction date').fill(`${dayAhead(options.days)}T12:00`);
  }
  if (options.note) await page.getByLabel('Note (optional)').fill(options.note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

test('empty history offers to add a transaction', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await openHistory(page);
  await goOffline(page);
  await expect(page.getByTestId('history-empty')).toContainText('No transactions yet.');
  await s03(page)
    .getByTestId('history-empty')
    .getByRole('link', { name: 'Add transaction' })
    .click();
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
});

test('pages 52 entries offline: 50, then Load more, newest day first', async ({ page }) => {
  test.setTimeout(300_000);
  await onboard(page, { opening: '100000' });
  await openHistory(page);
  await goOffline(page);
  for (let i = 1; i <= 52; i++) await addEntry(page, String(i), { days: i });

  await openHistory(page);
  await expect(rows(page)).toHaveCount(50);
  const firstDay = page.getByTestId('history-days').locator('.history-day').first();
  await expect(firstDay).toHaveAttribute('data-date', dayAhead(52));
  await expect(firstDay).toContainText('Expenses: SAR 52.00');
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(rows(page)).toHaveCount(52);
  await expect(page.getByText("That's everything.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});

test('a new entry shows at once; voided entries stay listed, out of the day totals', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await openHistory(page);
  await goOffline(page);
  await addEntry(page, '30', { days: 1 });
  await addEntry(page, '12.50', { days: 1, note: 'Bus card top-up', category: 'Transport' });
  await openHistory(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText('Expenses: SAR 42.50')).toBeVisible();

  await rows(page).filter({ hasText: 'Groceries' }).getByRole('link').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Deleted', { exact: true })).toBeVisible();

  await openHistory(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).filter({ hasText: 'Groceries' })).toHaveAttribute('data-voided', 'true');
  await expect(page.getByText('Expenses: SAR 12.50')).toBeVisible();
  await expect(rows(page).filter({ hasText: 'Transport' })).toContainText('Bus card top-up');
});

test('S19: date range, type and text filters; clearing restores everything', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await openHistory(page);
  await goOffline(page);
  await addEntry(page, '10', { days: 1, note: 'Weekly shop' });
  await addEntry(page, '20', { days: 2, category: 'Transport' });
  await addEntry(page, '3000', { days: 3, income: true });
  await openHistory(page);
  await expect(rows(page)).toHaveCount(3);

  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.locator('[data-screen-id="S19"]');
  await sheet.getByLabel('From').fill(dayAhead(2));
  await sheet.getByLabel('To').fill(dayAhead(3));
  await sheet.getByRole('button', { name: 'Apply' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page).toHaveURL(new RegExp(`from=${dayAhead(2)}&to=${dayAhead(3)}`));

  await page.getByRole('button', { name: 'Filters on' }).click();
  await sheet.getByRole('checkbox', { name: 'Income', exact: true }).check();
  await sheet.getByRole('button', { name: 'Apply' }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Salary');

  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(rows(page)).toHaveCount(3);

  await page.getByLabel('Search').fill('WEEKLY');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(rows(page)).toHaveCount(1);
  await page.getByLabel('Search').fill('nothing like this');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByTestId('history-empty')).toContainText(
    'No transactions match these filters.',
  );
  await page.getByTestId('history-empty').getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page)).toHaveCount(3);
});

test('S19 rejects a start date after the end date', async ({ page }) => {
  await onboard(page, { opening: '10' });
  await openHistory(page);
  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.locator('[data-screen-id="S19"]');
  await sheet.getByLabel('From').fill(dayAhead(5));
  await sheet.getByLabel('To').fill(dayAhead(1));
  await sheet.getByRole('button', { name: 'Apply' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('The start date is after the end date.');
  await sheet.getByLabel('Minimum amount').fill('1,5');
  await sheet.getByLabel('To').fill('');
  await sheet.getByRole('button', { name: 'Apply' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('Enter an amount such as 25 or 25.50.');
});

test('Arabic: history and filters run right to left', async ({ page }) => {
  await onboard(page, { language: 'ar', opening: '100' });
  await openHistory(page, 'المعاملات');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(s03(page).getByRole('heading', { level: 1 })).toHaveText('المعاملات');
  await page.getByRole('button', { name: 'التصفية' }).click();
  await expect(
    page.locator('[data-screen-id="S19"]').getByLabel('من', { exact: true }),
  ).toBeVisible();
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S03 and S19 (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '100' });
    await openHistory(page, language === 'en' ? 'Transactions' : 'المعاملات');
    if (language === 'en') await addEntry(page, '5', { days: 1, note: 'Coffee' });
    if (language === 'en') await openHistory(page);
    await expect(page).toHaveTitle(/\S/);
    await page.getByRole('button', { name: language === 'en' ? 'Filters' : 'التصفية' }).click();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
}
