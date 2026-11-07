import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, onboard, test } from './fixtures.ts';

// EP-018 PR B (S20) and EP-032 (Upcoming, Make recurring). Done-when: generation is idempotent
// across retries; pending dates never affect balances or reports until confirmed; Upcoming totals
// match the scheduled dates and never count as actual. The clock is fixed at Wednesday
// 4 Nov 2026, 10:00 in Riyadh, so today's 09:00 has passed.

test.use({ timezoneId: 'Asia/Riyadh' });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00+03:00') });
});

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function openRecurring(page: Page) {
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Recurring transactions' }).click();
  await expect(page.locator('[data-screen-id="S20"]')).toBeVisible();
}

async function expectHistory(page: Page, count: number) {
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  await expect(page.getByTestId(count === 0 ? 'history-empty' : 'history-row')).toHaveCount(
    count === 0 ? 1 : count,
  );
}

interface RuleOptions {
  title: string;
  amount: string;
  category?: string;
  frequency?: 'Daily' | 'Weekly' | 'Monthly' | 'Yearly';
  start?: string;
  automatic?: boolean;
}

async function addRule(page: Page, o: RuleOptions) {
  await openRecurring(page);
  await page.getByRole('link', { name: 'Add recurring rule' }).click();
  await page.getByLabel('Title').fill(o.title);
  await page.getByLabel('Amount').fill(o.amount);
  await page.getByLabel('Category').selectOption({ label: o.category ?? 'Groceries' });
  if (o.frequency) await page.getByRole('radio', { name: o.frequency }).click();
  if (o.start) await page.getByLabel('Start date').fill(o.start);
  if (o.automatic) await page.getByRole('radio', { name: 'Record automatically' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('rule-detail')).toBeVisible();
}

test('an automatic rule records each missed date once, and a reload records nothing more', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await addRule(page, {
    title: 'Coffee',
    amount: '10',
    frequency: 'Daily',
    start: '2026-11-02',
    automatic: true,
  });
  await expect(page.getByTestId('rule-schedule')).toHaveText('Every day, at 09:00');
  // The app opens again: the catch-up records 2, 3 and 4 Nov.
  await page.reload();
  await expect(page.getByTestId('occurrence-row')).toHaveCount(3);
  await tab(page, 'home');
  await expect(page.getByTestId('recurring-notice')).toContainText('Recorded: 3');
  await expect(page.getByTestId('recurring-notice')).toContainText('Waiting for you: 0');
  await expectHistory(page, 3);
  await tab(page, 'wallets');
  await expect(page.locator('[data-screen-id="S06"]')).toContainText('970.00');

  await page.reload();
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  await expect(page.getByTestId('recurring-notice')).toHaveCount(0);
  await expectHistory(page, 3);

  // Returning to the tab the next day records that day (D8).
  await page.clock.setSystemTime(new Date('2026-11-05T10:00:00+03:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await tab(page, 'home');
  await expect(page.getByTestId('recurring-notice')).toContainText('Recorded: 1');
  await page.getByRole('link', { name: 'Open recurring transactions' }).click();
  await expect(page.getByTestId('rule-row')).toContainText('Coffee');
  await expectHistory(page, 4);
});

test('a confirm-first rule waits; confirming on S04 records once, skipping records nothing', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await addRule(page, { title: 'Lunch', amount: '25', frequency: 'Daily', start: '2026-11-03' });
  await page.reload();
  await expect(page.getByTestId('occurrence-row')).toHaveCount(2);
  await tab(page, 'home');
  await expect(page.getByTestId('recurring-notice')).toContainText('Waiting for you: 2');
  await expectHistory(page, 0);
  await tab(page, 'wallets');
  await expect(page.locator('[data-screen-id="S06"]')).toContainText('1,000.00');

  await openRecurring(page);
  await expect(page.getByTestId('pending-row')).toHaveCount(2);
  await page.getByRole('link', { name: /Review and confirm Lunch on Nov 3/ }).click();
  await expect(page.getByRole('heading', { name: 'Confirm recurring entry' })).toBeVisible();
  await expect(page.getByTestId('from-occurrence')).toContainText('Lunch');
  await expect(page.getByLabel('Transaction date')).toHaveValue('2026-11-03T09:00');
  await expect(page.getByRole('radio', { name: 'Income' })).toBeDisabled();
  await page.getByLabel('Amount').fill('30');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expectHistory(page, 1);

  await openRecurring(page);
  await expect(page.getByTestId('pending-row')).toHaveCount(1);
  await page.getByRole('button', { name: /Skip Lunch on Nov 4/ }).click();
  await expect(page.getByTestId('pending-row')).toHaveCount(0);
  await page.reload();
  await expectHistory(page, 1);
  await tab(page, 'wallets');
  await expect(page.locator('[data-screen-id="S06"]')).toContainText('970.00');
});

test('Upcoming shows expected totals that never count as actual', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await addRule(page, {
    title: 'Groceries run',
    amount: '50',
    frequency: 'Weekly',
    start: '2026-11-05',
    automatic: true,
  });
  await openRecurring(page);
  await page.getByRole('tab', { name: 'Upcoming' }).click();
  // Weekly on Thursday (the start date's weekday): 5 Nov in the next 7 days, 5 dates in 30.
  await expect(page.getByTestId('upcoming-row')).toHaveCount(1);
  await expect(page.getByTestId('expected-expense')).toContainText('50.00');
  await page.getByRole('radio', { name: 'Next 30 days' }).click();
  await expect(page.getByTestId('upcoming-row')).toHaveCount(5);
  await expect(page.getByTestId('expected-expense')).toContainText('250.00');
  await page.getByRole('radio', { name: 'Custom range' }).click();
  await page.getByLabel('From').fill('2026-11-10');
  await page.getByLabel('To').fill('2026-11-01');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByText('at most 366 days later')).toBeVisible();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
  // Nothing was recorded.
  await expectHistory(page, 0);
  await tab(page, 'home');
  await expect(page.getByTestId('checklist')).toBeVisible();
});

test('Make recurring from a template keeps working after the template is deleted', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Templates' }).click();
  await page.getByRole('link', { name: 'Add template' }).click();
  await page.getByLabel('Title').fill('Internet bill');
  await page.getByLabel('Default wallet (optional)').selectOption({ label: 'Cash (SAR)' });
  await page.getByLabel('Default amount (optional)').fill('120');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('template-row')).toContainText('Internet bill');
  await page.getByRole('link', { name: 'Make recurring' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Internet bill');
  await expect(page.getByLabel('Amount')).toHaveValue('120.00');
  await page.getByLabel('Category').selectOption({ label: 'Groceries' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('rule-detail')).toBeVisible();

  await tab(page, 'more');
  await page.getByRole('link', { name: 'Templates' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('templates-empty')).toBeVisible();
  await openRecurring(page);
  await expect(page.getByTestId('rule-row')).toContainText('Internet bill');
  await expect(page.getByTestId('rule-row')).toContainText('120.00');
});

test('S20 in Arabic mirrors and reads the schedule in Arabic', async ({ page }) => {
  await onboard(page, { language: 'ar', opening: '1000' });
  await tab(page, 'more');
  await page.getByRole('link', { name: 'المعاملات المتكررة' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('rules-empty')).toBeVisible();
  await page.getByRole('link', { name: 'إضافة قاعدة متكررة' }).click();
  await page.getByLabel('العنوان').fill('الإيجار');
  await page.getByLabel('المبلغ').fill('3000');
  await page.getByLabel('الفئة').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.getByTestId('rule-schedule')).toHaveText('كل شهر في اليوم 4، الساعة 09:00');
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});
