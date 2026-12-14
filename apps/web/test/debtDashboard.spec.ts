import AxeBuilder from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-057: S21 Debt & Installment dashboard. What is owed and coming up first; the period's
// expenses, cash paid and money lent apart, never added; the expense figure opens an S03 list
// whose day totals equal it (ADR-021).

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

function nextMonth(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10);
}

async function seed(page: Page, language: Language) {
  const t = (key: Key) => translate(language, key);
  await onboard(page, { language, opening: '5000' });
  await goOffline(page);
  // A phone for 1,200 with 200 down and a 60 fee added to what is owed.
  await more(page, 'debts');
  await page.getByRole('link', { name: t('inst.buy') }).click();
  await page.getByLabel(t('inst.whatBought')).fill('Phone');
  await page.getByLabel(t('inst.price')).fill('1200');
  await page.getByLabel(t('inst.category')).selectOption({ index: 1 });
  await page.locator('#inst-provider').fill('Tabby');
  await page.getByLabel(t('inst.downPayment')).fill('200');
  await page.getByRole('button', { name: t('inst.addCharge') }).click();
  await page.getByLabel(t('inst.chargeAmount')).fill('60');
  await page.getByLabel(t('inst.count')).fill('4');
  await page.getByLabel(t('inst.firstDue')).fill(nextMonth());
  await page.getByRole('button', { name: t('inst.save') }).click();
  await expect(page.getByTestId('financing-owed')).toContainText('1,060.00');
  // 300 lent to Sara, with no wallet.
  await more(page, 'debts');
  await page.getByRole('link', { name: t('debt.add') }).click();
  await page.getByLabel(t('debt.counterpartyName')).fill('Sara');
  await page.getByLabel(t('debt.amount')).fill('300');
  await page.getByRole('button', { name: t('debt.save') }).click();
  await expect(page.getByTestId('debt-outstanding')).toContainText('300.00');
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`S21 (${language}): owed each way, the period's figures apart, and a reconciled drill-down`, async ({
    page,
  }) => {
    await seed(page, language);
    await more(page, 'debt-overview');
    await expect(page.getByRole('heading', { name: t('screen.S21') })).toBeVisible();
    await expect(page.getByTestId('debt-dash-outstanding-payable')).toContainText('1,060.00');
    await expect(page.getByTestId('debt-dash-outstanding-receivable')).toContainText('300.00');
    // The first installment is next month: due soon only when within 30 days, never overdue.
    await expect(page.getByTestId('debt-dash-overdue-payable')).toHaveCount(0);
    // This month: the purchase and its fee are expenses; the down payment is cash paid.
    await expect(page.getByTestId('debt-dash-expenses-net')).toContainText('1,260.00');
    await expect(page.getByTestId('dd-purchase')).toContainText('1,200.00');
    await expect(page.getByTestId('dd-charge')).toContainText('60.00');
    await expect(page.getByTestId('debt-dash-cash-paid')).toContainText('200.00');
    await expect(page.getByTestId('dd-received')).toContainText('0.00');
    await expect(page.getByTestId('debt-dash-row')).toHaveCount(2);
    await axe(page);

    // The expense figure opens S03 filtered to the same records, and its day total matches.
    await page.getByTestId('debt-dash-expenses-link').click();
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await expect(page.getByTestId('chip-debt')).toContainText(t('txlist.chip.debtRelated'));
    await expect(page.locator('.day-totals').first()).toContainText(t('txlist.day.expense'));
    await expect(page.locator('.day-totals').first()).toContainText('1,260.00');
  });
}

const t = (key: Key) => translate('en', key);

test('S21 opens from More, S15 and Home; Closed debts opens S15 on its Closed list', async ({
  page,
}) => {
  await seed(page, 'en');
  await more(page, 'debts');
  await page.getByTestId('debts-overview-link').click();
  await expect(page.locator('[data-screen-id="S21"]')).toBeVisible();
  await tab(page, 'home');
  await page.getByTestId('widget-debts').getByTestId('debts-overview-link').click();
  await expect(page.locator('[data-screen-id="S21"]')).toBeVisible();
  // Last month: the period's figures are empty; what is owed, as of today, is not.
  await page.locator('#debt-dash-range').selectOption('lastMonth');
  await expect(page.getByTestId('debt-dash-expenses-net')).toContainText('0.00');
  await expect(page.getByTestId('debt-dash-outstanding-payable')).toContainText('1,060.00');
  await page.locator('#debt-dash-range').selectOption('allTime');
  await expect(page.getByTestId('debt-dash-expenses-net')).toContainText('1,260.00');
  // No closed debt yet; writing Sara's off closes one.
  await expect(page.getByTestId('debt-dash-closed')).toHaveCount(0);
  await page.locator('[data-testid="debt-dash-row"][data-counterparty="Sara"] a').click();
  await page.getByRole('button', { name: t('debt.writeOff') }).click();
  await page
    .getByTestId('write-off')
    .getByRole('button', { name: t('debt.writeOff') })
    .click();
  await expect(page.getByTestId('debt-status')).toHaveAttribute('data-status', 'writtenOff');
  await more(page, 'debt-overview');
  await expect(page.getByTestId('debt-dash-owed-receivable')).toHaveCount(1);
  await expect(page.getByTestId('debt-dash-outstanding-receivable')).toContainText('0.00');
  await expect(page.getByTestId('debt-dash-noncash-receivable')).toContainText('300.00');
  await page.getByTestId('debt-dash-closed').click();
  await expect(page.locator('[data-screen-id="S15"]')).toBeVisible();
  await expect(page.locator('[data-testid="debt-row"][data-counterparty="Sara"]')).toBeVisible();
});

test('S21: an empty state with one action', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await more(page, 'debt-overview');
  await expect(page.getByTestId('debt-dash-empty')).toBeVisible();
  await expect(page.getByTestId('debt-dash-empty').getByRole('link')).toHaveCount(1);
});

for (const language of ['en', 'ar'] as const) {
  test(`S21 at 200% text on a 320 px phone: no sideways scroll (${language})`, async ({ page }) => {
    await seed(page, language);
    await more(page, 'debt-overview');
    await expect(page.getByTestId('debt-dash-row')).toHaveCount(2);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${String(width)} px`).toBeLessThanOrEqual(0);
    }
  });
}

// Screenshots for the owner's look-and-feel review (R14), on request only, in Chromium:
//   EP057_SCREENSHOTS=1 pnpm exec playwright test debtDashboard --project=chromium -g screenshots
const OUT = fileURLToPath(new URL('../../../docs/ep-057/screenshots/', import.meta.url));
for (const language of ['en', 'ar'] as const) {
  test(`S21 screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(process.env['EP057_SCREENSHOTS'] !== '1', 'Screenshots on request only');
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const t = (key: Key) => translate(language, key);
    await seed(page, language);
    await page.getByRole('link', { name: t('debt.pay') }).click();
    await page.getByLabel(t('payment.amount')).fill('100');
    await page.getByRole('button', { name: t('payment.save') }).click();
    await more(page, 'debt-overview');
    await expect(page.getByTestId('debt-dash-row')).toHaveCount(2);
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
    for (const size of [
      { name: 'phone', width: 390, height: 844 },
      { name: 'desktop', width: 1280, height: 860 },
    ]) {
      await page.setViewportSize(size);
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.screenshot({
          path: `${OUT}s21-${language}-${scheme}-${size.name}.png`,
          fullPage: true,
        });
      }
    }
  });
}
