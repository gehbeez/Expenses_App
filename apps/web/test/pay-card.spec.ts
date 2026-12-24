// F-05.06 ("Pay card", owner, 2026-12-24): S07 of a credit wallet opens S04 as a transfer into
// the card from another wallet, with what is left to pay on the last statement filled in.
// Nothing posts until Save; the payment lowers what is owed and adds no expense (INV-D14).
import AxeBuilder from '@axe-core/playwright';
import { translate } from '@expense-planner/ui';
import { expect, onboard, pickCategory, test } from './fixtures.ts';
import { tab } from './routes.ts';

const t = (key: Parameters<typeof translate>[1]) => translate('en', key);

/** A local `datetime-local` value `days` before now. */
function daysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T12:00`;
}

test('Pay card opens a prefilled transfer into the card; it lowers what is owed, no expense', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await tab(page, 'wallets');
  await page.locator('a[href="/wallets/new/"]').first().click();
  await page.locator('#wallet-name').fill('Visa');
  await page.locator('#wallet-type').selectOption('credit');
  await page.getByRole('button', { name: t('onboarding.wallet.create') }).click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  // Statements on the 1st: a purchase 45 days ago is always on the last statement.
  await page.getByRole('button', { name: t('wallet.edit') }).click();
  await page.locator('#wallet-statementDay').fill('1');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.getByTestId('credit-pay')).toBeVisible();

  await tab(page, 'add');
  await page.getByLabel(t('tx.amount')).fill('300');
  await pickCategory(page, 'Groceries');
  await page.locator('main #tx-wallet').click();
  await page.locator('dialog.sheet[open] .choice-row:has(.choice-name:text-is("Visa"))').click();
  await page.locator('main #tx-date').fill(daysAgo(45));
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  await tab(page, 'wallets');
  await page.locator('.wallet-row[data-wallet="Visa"]').getByRole('link').click();
  await expect(page.getByTestId('credit-left-to-pay')).toContainText('300.00');
  await expect(page.getByTestId('credit-outstanding')).toContainText('300.00');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await page.getByTestId('credit-pay').click();
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await expect(page.getByRole('radio', { name: t('tx.type.transfer') })).toBeChecked();
  await expect(page.locator('main #tx-wallet')).toContainText(t('onboarding.wallet.defaultName'));
  await expect(page.locator('main #tx-destination')).toContainText('Visa');
  await expect(page.getByLabel(t('tx.amount'))).toHaveValue('300.00');

  // Nothing is posted by opening the form.
  await tab(page, 'wallets');
  await page.locator('.wallet-row[data-wallet="Visa"]').getByRole('link').click();
  await expect(page.getByTestId('credit-outstanding')).toContainText('300.00');

  await page.getByTestId('credit-pay').click();
  await expect(page.getByLabel(t('tx.amount'))).toHaveValue('300.00');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  await tab(page, 'wallets');
  await expect(page.locator('.wallet-row[data-wallet="Visa"]')).toContainText('0.00');
  await expect(
    page.locator(`.wallet-row[data-wallet="${t('onboarding.wallet.defaultName')}"]`),
  ).toContainText('700.00');
  await page.locator('.wallet-row[data-wallet="Visa"]').getByRole('link').click();
  await expect(page.getByTestId('credit-left-to-pay')).toContainText(t('credit.paid'));

  // Home's expenses for the payment's month are untouched: the 300 was spent 45 days ago.
  await tab(page, 'transactions');
  await expect(page.getByTestId('history-row')).toHaveCount(2);
});
