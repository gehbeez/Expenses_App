import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// Batch 10 PR B (ADR-048, EP-104 and EP-105): a Return of an installment purchase, split between
// cash back and an amount off what is owed; partial forgiveness and its cancel; a charge on money
// lent, paid as income, waived and cancelled. Offline, in English and Arabic.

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

/** 1,200 phone, 200 down, a 60 charge added: 1,060 owed, in 4 installments. */
async function buyPhone(page: Page, language: Language) {
  const t = (key: Key) => translate(language, key);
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
}

async function walletBalance(page: Page) {
  await tab(page, 'wallets');
  await page.locator('.wallet-row').first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  return page.getByTestId('balance');
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`a Return (${language}): cash back and an amount off what is owed, confirmed once`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '5000' });
    await goOffline(page);
    await buyPhone(page, language);
    await page.getByTestId('financing').getByRole('link').first().click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await expect(page.getByRole('link', { name: t('refund.add') })).toHaveCount(0);
    await page.getByRole('link', { name: t('return.action') }).click();

    await expect(page.getByTestId('return-owed')).toContainText('1,060.00');
    await page.getByLabel(t('return.wallet')).selectOption({ index: 1 });
    await page.locator('#return-wallet-amount').fill('100');
    // More than what is owed is refused before anything is written (D3).
    await page.getByLabel(t('return.debtAmount')).fill('1100');
    await page.getByRole('button', { name: t('return.review') }).click();
    await expect(page.getByText(t('return.error.overOwed'))).toBeVisible();

    await page.getByLabel(t('return.debtAmount')).fill('300');
    await page.getByRole('button', { name: t('return.review') }).click();
    await expect(page.getByTestId('return-review')).toContainText('760.00');
    await expect(page.getByTestId('return-review')).toContainText('400.00');
    await axe(page);
    await page.getByRole('button', { name: t('return.confirm') }).click();

    // Back on S05: two refunds, one of them off what is owed.
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await expect(page.getByTestId('refund-off-debt')).toHaveCount(1);
    await page.getByRole('link', { name: t('inst.openDebt') }).click();
    await expect(page.getByTestId('financing-owed')).toContainText('760.00');
    await expect(page.getByTestId('financing-returns')).toContainText('300.00');
    await expect(page.getByTestId('return-off-debt-row')).toHaveCount(1);

    // Cash: 5,000 - 200 down + 100 back. The part off what is owed moved no cash.
    await expect(await walletBalance(page)).toContainText('4,900.00');
  });

  test(`partial forgiveness (${language}): lowers what is owed, no cash; cancel restores it`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '500' });
    await goOffline(page);
    await more(page, 'debts');
    await page.getByRole('link', { name: t('debt.add') }).click();
    await page.getByLabel(t('debt.counterpartyName')).fill('Sara');
    await page.getByLabel(t('debt.amount')).fill('500');
    await page.getByRole('button', { name: t('debt.save') }).click();
    await expect(page.getByTestId('debt-outstanding')).toContainText('500.00');

    await page.getByRole('button', { name: t('forgive.action') }).click();
    await page.getByLabel(t('forgive.amount')).fill('100');
    await page.getByLabel(t('forgive.reason')).fill('Gift');
    await axe(page);
    await page.getByRole('button', { name: t('forgive.save'), exact: true }).click();
    await expect(page.getByTestId('debt-outstanding')).toContainText('400.00');
    await expect(page.getByTestId('forgiveness-row')).toContainText('Gift');

    await page.getByRole('button', { name: t('forgive.cancel') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('forgive.cancel') })
      .click();
    await expect(page.getByTestId('debt-outstanding')).toContainText('500.00');
    await expect(page.getByTestId('forgiveness-row')).toHaveAttribute('data-cancelled', 'true');
    // No cash moved: the debt was entered without one, and forgiving moves none.
    await expect(await walletBalance(page)).toContainText('500.00');
  });
}

const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);

test('a charge on money lent: income only when paid; waive and cancel post nothing', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  // S02 shows its figures once an expense exists (EP-012 checklist).
  await tab(page, 'add');
  await page.getByLabel(t('tx.amount')).fill('10');
  await pickCategory(page, 'Groceries');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await more(page, 'debts');
  await page.getByRole('link', { name: t('debt.add') }).click();
  await page.getByLabel(t('debt.counterpartyName')).fill('Omar');
  await page.getByLabel(t('debt.amount')).fill('300');
  await page.getByRole('button', { name: t('debt.save') }).click();

  // Two charges: one to pay, one to waive in part then cancel.
  for (const amount of ['50', '20']) {
    await page.getByRole('button', { name: t('lent.add') }).click();
    await page.getByLabel(t('lent.amount')).fill(amount);
    await page.getByRole('button', { name: t('lent.save') }).click();
  }
  await expect(page.getByTestId('lent-charge-row')).toHaveCount(2);
  await expect(page.getByTestId('debt-outstanding')).toContainText('370.00');

  // Waive 5 of the 20, then cancel what is left of it.
  await page
    .getByTestId('lent-charge-row')
    .nth(1)
    .getByRole('button', { name: t('lent.waive') })
    .click();
  await page.getByTestId('lent-charge-dialog').getByLabel(t('lent.amount')).fill('5');
  await page
    .getByTestId('lent-charge-dialog')
    .getByRole('button', { name: t('common.save') })
    .click();
  await expect(page.getByTestId('debt-outstanding')).toContainText('365.00');
  await page
    .getByTestId('lent-charge-row')
    .nth(1)
    .getByRole('button', { name: t('lent.cancel') })
    .click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('lent.cancel') })
    .click();
  await expect(
    page.locator('[data-testid="lent-charge-row"][data-status="cancelled"]'),
  ).toHaveCount(1);
  await expect(page.getByTestId('debt-outstanding')).toContainText('350.00');

  // A payment of 100 with the 50 charge (prefilled, A1): 150 in, 50 of it income.
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await expect(page.getByLabel(t('payment.charges'))).toHaveValue('50.00');
  await page.getByLabel(t('payment.amount')).fill('100');
  await page.getByLabel(t('payment.chargeCategory')).selectOption({ index: 1 });
  await expect(page.getByTestId('payment-preview')).toBeVisible();
  await axe(page);
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(page.getByTestId('debt-outstanding')).toContainText('200.00');
  await expect(page.locator('[data-testid="lent-charge-row"][data-status="paid"]')).toHaveCount(1);

  // 1,000 - 10 spent + 150 received (the debt was entered without cash).
  await expect(await walletBalance(page)).toContainText('1,140.00');
  await tab(page, 'home');
  await expect(page.getByTestId('tile-income')).toContainText('50.00');
});
