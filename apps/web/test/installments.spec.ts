import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-038 PR C: buy in installments, the schedule, payments, early settlement, price correction,
// charges and write-off, offline, in English and Arabic (ADR-021, ADR-030).

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

/** The first day of next month and the one after, as YYYY-MM-DD in the browser's clock. */
function nextMonth(offset = 1): string {
  const d = new Date();
  const m = new Date(Date.UTC(d.getFullYear(), d.getMonth() + offset, 1));
  return m.toISOString().slice(0, 10);
}

async function buyPhone(page: Page, language: Language) {
  const t = (key: Key) => translate(language, key);
  await more(page, 'debts');
  await page.getByRole('link', { name: t('inst.buy') }).click();
  await expect(page.getByRole('heading', { name: t('inst.title') })).toBeVisible();
  await page.getByLabel(t('inst.whatBought')).fill('Phone');
  await page.getByLabel(t('inst.price')).fill('1200');
  await page.getByLabel(t('inst.category')).selectOption({ index: 1 });
  await page.locator('#inst-provider').fill('Tabby');
  await page.getByLabel(t('inst.downPayment')).fill('200');
  await page.getByRole('button', { name: t('inst.addCharge') }).click();
  await page.getByLabel(t('inst.chargeAmount')).fill('60');
  await page.getByLabel(t('inst.count')).fill('4');
  await page.getByLabel(t('inst.firstDue')).fill(nextMonth());
  await expect(page.getByTestId('inst-obligation')).toContainText('1,060.00');
  await expect(page.getByTestId('inst-each')).toContainText('265.00');
  await page.getByRole('button', { name: t('inst.save') }).click();
  await expect(page.getByTestId('financing-owed')).toContainText('1,060.00');
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`buy in installments (${language}): one expense, a schedule, payments that are never expenses`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '5000' });
    await goOffline(page);
    await buyPhone(page, language);
    await axe(page);
    await expect(page.getByTestId('schedule-row')).toHaveCount(4);
    await expect(page.getByTestId('schedule-next')).toContainText('265.00');
    await expect(page.getByTestId('financing-paid')).toContainText('200.00');

    // A payment toward the first installment moves the wallet, not expenses.
    await page.getByRole('link', { name: t('debt.pay') }).click();
    await page.getByLabel(t('payment.amount')).fill('265');
    await page.getByRole('button', { name: t('payment.save') }).click();
    await expect(page.getByTestId('financing-owed')).toContainText('795.00');
    await expect(page.locator('[data-testid="schedule-row"]').first()).toHaveAttribute(
      'data-status',
      'paid',
    );

    // Home counts the price and the added charge once, in the purchase month.
    await tab(page, 'home');
    await expect(page.getByTestId('tile-expense')).toContainText('1,260.00');
  });
}

const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);

test('correct the price, rebate a charge, then settle in full with a discount', async ({
  page,
}) => {
  await onboard(page, { opening: '5000' });
  await goOffline(page);
  await buyPhone(page, 'en');

  await page.getByRole('button', { name: t('inst.correct') }).click();
  await page.getByLabel(t('inst.newPrice')).fill('1100');
  await page
    .getByTestId('inst-dialog')
    .getByRole('button', { name: t('common.save') })
    .click();
  await expect(page.getByTestId('financing-owed')).toContainText('960.00');
  // The schedule no longer matches, and says so.
  await expect(page.getByTestId('schedule-needs-update')).toBeVisible();

  await page
    .getByTestId('charge-row')
    .getByRole('button', { name: t('inst.rebate') })
    .click();
  await page.getByLabel(t('inst.chargeAmount')).fill('20');
  await page
    .getByTestId('inst-dialog')
    .getByRole('button', { name: t('common.save') })
    .click();
  await expect(page.getByTestId('financing-owed')).toContainText('940.00');

  await page.getByRole('link', { name: t('inst.settleEarly') }).click();
  await page.getByLabel(t('settle.discount')).fill('40');
  await page.getByLabel(t('settle.discountReason')).fill('Paid early');
  await expect(page.getByTestId('settle-final')).toContainText('900.00');
  await axe(page);
  await page.getByRole('button', { name: t('settle.confirm') }).click();
  await expect(page.getByTestId('debt-status')).toHaveAttribute('data-status', 'settled');
});

test('a late fee added to the debt, and a write-off with a reason kept after reopening', async ({
  page,
}) => {
  await onboard(page, { opening: '5000' });
  await goOffline(page);
  await buyPhone(page, 'en');
  await page.getByRole('link', { name: t('charge.title') }).click();
  await page.getByLabel(t('inst.chargeAmount')).fill('25');
  await page.getByRole('button', { name: t('charge.save') }).click();
  await expect(page.getByTestId('financing-owed')).toContainText('1,085.00');
  await expect(page.getByTestId('charge-row')).toHaveCount(2);

  await page.getByRole('button', { name: t('debt.writeOff') }).click();
  await page.getByLabel(t('inst.reason')).fill('Shop closed');
  await page
    .getByTestId('write-off')
    .getByRole('button', { name: t('debt.writeOff') })
    .click();
  await expect(page.getByTestId('debt-status')).toHaveAttribute('data-status', 'writtenOff');
  await page.getByRole('button', { name: t('debt.reopen') }).click();
  await expect(page.getByTestId('write-off-history')).toContainText('Shop closed');
});

test('S04 hands a new expense to the installment form; S05 links the purchase to its debt', async ({
  page,
}) => {
  await onboard(page, { opening: '5000' });
  await goOffline(page);
  await tab(page, 'add');
  await page.getByLabel(t('tx.amount')).fill('999');
  await page.getByRole('link', { name: t('inst.buy') }).click();
  await expect(page.getByLabel(t('inst.price'))).toHaveValue('999');
  await page.goBack();
  await buyPhone(page, 'en');
  await page.getByTestId('financing').getByRole('link').first().click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('financed-by-debt')).toBeVisible();
  await expect(page.getByRole('button', { name: t('tx.delete') })).toHaveCount(0);
  await expect(page.getByRole('link', { name: t('refund.add') })).toHaveCount(0);
  await page.getByRole('link', { name: t('inst.openDebt') }).click();
  await expect(page.getByTestId('financing')).toBeVisible();
});

test('an early payment, then lower later installments with the same final date (D4)', async ({
  page,
}) => {
  await onboard(page, { opening: '5000' });
  await goOffline(page);
  await buyPhone(page, 'en');
  const lastDate = await page.getByTestId('schedule-row').last().textContent();
  // 465 covers the first installment and 200 of the second: by default the plan keeps its dates.
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await page.getByLabel(t('payment.amount')).fill('465');
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(page.getByTestId('financing-owed')).toContainText('595.00');
  await expect(page.getByTestId('schedule-row')).toHaveCount(4);

  await page.getByRole('link', { name: t('inst.lower') }).click();
  await expect(page.getByTestId('schedule-respread')).toBeVisible();
  await axe(page);
  await page.getByRole('button', { name: t('inst.planAgain') }).click();
  // Same final date; the installments left share what is still owed, and never change it.
  await expect(page.getByTestId('financing-owed')).toContainText('595.00');
  const rows = page.getByTestId('schedule-row');
  const finalDate = /[A-Z][a-z]{2} \d{1,2}, \d{4}/.exec(lastDate ?? '')?.[0];
  expect(finalDate).toBeTruthy();
  await expect(rows.last()).not.toContainText('265.00');
  await expect(rows.last()).toContainText(finalDate!);
  await expect(page.getByTestId('schedule-next')).not.toContainText('265.00');
});

test('a financed debt takes a reminder and an overdue reminder (D7, Q3)', async ({ page }) => {
  await onboard(page, { opening: '5000' });
  await goOffline(page);
  await buyPhone(page, 'en');
  await page.getByRole('link', { name: t('debt.edit') }).click();
  await page.getByLabel(t('reminder.label')).selectOption({ label: t('reminder.days.1') });
  await page.getByLabel(t('debt.overdueReminder')).check();
  await axe(page);
  await page.getByRole('button', { name: t('debt.save'), exact: true }).click();
  await expect(page.getByTestId('financing')).toBeVisible();
  await page.getByRole('link', { name: t('debt.edit') }).click();
  await expect(page.getByLabel(t('reminder.label'))).toHaveValue('1');
  await expect(page.getByLabel(t('debt.overdueReminder'))).toBeChecked();
});

for (const language of ['en', 'ar'] as const) {
  const tl = (key: Key) => translate(language, key);
  test(`installment screens fit 320 px and 1280 px at 200% text (${language})`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await onboard(page, { language, opening: '5000' });
    await buyPhone(page, language);
    const debtUrl = page.url();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    const screens: [string, () => Promise<void>][] = [
      ['debt', () => Promise.resolve()],
      ['schedule', () => page.getByRole('link', { name: tl('inst.lower') }).click()],
      ['settle', () => page.getByRole('link', { name: tl('inst.settleEarly') }).click()],
      ['charge', () => page.getByRole('link', { name: tl('charge.title') }).click()],
    ];
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, open] of screens) {
        await open();
        // All four are S15, so wait for the address to change before checking the screen.
        if (name !== 'debt') await expect(page).not.toHaveURL(debtUrl);
        await expect(page.locator('[data-screen-id="S15"]')).toBeVisible();
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(sideways, `${name} (${language}) at ${width} px scrolls sideways`).toBe(false);
        if (name !== 'debt') await page.goBack();
        await expect(page).toHaveURL(debtUrl);
      }
    }
  });
}

test.describe('the write-off history in the profile time zone', () => {
  test.use({ timezoneId: 'Asia/Riyadh' });

  test('a debt reopened just after midnight shows the local date, not the UTC one', async ({
    page,
  }) => {
    // 02:30 in Riyadh on Dec 4 is still Dec 3 in UTC.
    await page.clock.install({ time: new Date('2026-12-04T02:30:00+03:00') });
    await onboard(page, { language: 'en', opening: '5000' });
    await buyPhone(page, 'en');
    await page.getByRole('button', { name: t('debt.writeOff') }).click();
    await page
      .getByTestId('write-off')
      .getByRole('button', { name: t('debt.writeOff') })
      .click();
    await page.getByRole('button', { name: t('debt.reopen') }).click();
    await expect(page.getByTestId('write-off-history')).toContainText(
      t('inst.reopened', { date: 'Dec 4, 2026' }),
    );
  });
});
