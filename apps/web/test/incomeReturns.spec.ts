import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, pickCategory, test } from './fixtures.ts';
import { tab } from './routes.ts';

// EP-116 (ADR-050): an income given back. Cash leaves the wallet, net income falls in the
// return's month, the income stays as it is and cannot be deleted while the return is active;
// deleting the return restores every figure. Offline, in English and Arabic; a move to another
// income restarts the form (ADR-047).

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

/** Records an entry on S04 and stays on its S05. */
async function add(page: Page, language: Language, kind: 'income' | 'expense', amount: string) {
  const t = (key: Key) => translate(language, key);
  await tab(page, 'add');
  if (kind === 'income') await page.getByRole('radio', { name: t('tx.type.income') }).click();
  await page.getByLabel(t('tx.amount')).fill(amount);
  await pickCategory(
    page,
    kind === 'income'
      ? language === 'en'
        ? 'Salary'
        : 'الراتب'
      : language === 'en'
        ? 'Groceries'
        : 'البقالة',
  );
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

async function walletBalance(page: Page) {
  await tab(page, 'wallets');
  await page.locator('.wallet-row').first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  return page.getByTestId('balance');
}

/** On the income's S05: gives back `amount` through the reviewed form, back on S05. */
async function giveBack(page: Page, language: Language, amount: string) {
  const t = (key: Key) => translate(language, key);
  await page.getByRole('link', { name: t('incomeReturn.action'), exact: true }).click();
  await page.getByLabel(t('incomeReturn.amount'), { exact: false }).fill(amount);
  await page.getByRole('button', { name: t('chargeReturn.review') }).click();
  await expect(page.getByTestId('income-return-review')).toBeVisible();
  await page.getByRole('button', { name: t('chargeReturn.confirm') }).click();
  await expect(page.getByTestId('income-return-row')).toHaveCount(1);
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`an income given back (${language}): cash out, net income down, income protected`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    // S02 shows its figures once an expense exists (EP-012 checklist).
    await add(page, language, 'expense', '10');
    await add(page, language, 'income', '500');

    await page.getByRole('link', { name: t('incomeReturn.action'), exact: true }).click();
    await expect(page.getByTestId('income-returnable')).toContainText('500.00');
    // More than was received is refused before anything is written.
    await page.getByLabel(t('incomeReturn.amount'), { exact: false }).fill('500.01');
    await page.getByRole('button', { name: t('chargeReturn.review') }).click();
    await expect(page.getByText(t('incomeReturn.error.overCap'))).toBeVisible();
    await page.getByLabel(t('incomeReturn.amount'), { exact: false }).fill('120');
    await page.getByRole('button', { name: t('chargeReturn.review') }).click();
    await expect(page.getByTestId('income-return-review')).toBeVisible();
    await axe(page);
    await page.getByRole('button', { name: t('chargeReturn.confirm') }).click();

    // Back on the income's S05: the income is unchanged, its return listed, and it can't be deleted.
    await expect(page.getByTestId('income-return-row')).toHaveCount(1);
    await expect(page.getByTestId('detail-amount')).toContainText('500.00');
    await expect(page.getByTestId('income-returnable')).toContainText('380.00');
    await axe(page);
    await page.getByRole('button', { name: t('tx.delete') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('tx.delete') })
      .click();
    await expect(page.getByText(t('tx.error.refundProtected'))).toBeVisible();

    // 1,000 - 10 spent + 500 received - 120 given back.
    await expect(await walletBalance(page)).toContainText('1,370.00');
    await tab(page, 'home');
    await expect(page.getByTestId('tile-income')).toContainText('380.00');
    await expect(page.getByTestId('income-return-lines')).toContainText('500.00');
    await expect(page.getByTestId('income-return-lines')).toContainText('120.00');
  });

  test(`a return of income deleted (${language}): every figure restored, kept as deleted`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await add(page, language, 'expense', '10');
    await add(page, language, 'income', '500');
    await giveBack(page, language, '120');

    // The income figure drills down to the income and its return.
    await tab(page, 'home');
    await page.getByTestId('tile-income').click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('day-income-returns').first()).toContainText('120.00');
    await page
      .getByRole('link', { name: new RegExp(t('history.incomeTxReturn')) })
      .first()
      .click();

    // Its detail: no Edit, a link to its income; Delete restores every figure.
    await expect(page.getByTestId('income-return-no-edit')).toBeVisible();
    await expect(page.getByRole('link', { name: t('tx.edit') })).toHaveCount(0);
    await axe(page);
    await page.getByRole('button', { name: t('chargeReturn.delete') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('chargeReturn.delete') })
      .click();
    await expect(page.getByText(t('tx.voided')).first()).toBeVisible();
    // The detail has redrawn as deleted (no actions) before its link is used.
    await expect(page.getByRole('button', { name: t('chargeReturn.delete') })).toHaveCount(0);
    // The income can be returned in full again, and the deleted return stays in its list.
    await page.getByRole('link', { name: t('refund.openIncome') }).click();
    await expect(page.getByTestId('income-returnable')).toContainText('500.00');
    await expect(page.locator('[data-testid="income-return-row"][data-voided]')).toHaveCount(1);
    await tab(page, 'home');
    await expect(page.getByTestId('tile-income')).toContainText('500.00');
    await expect(page.getByTestId('income-return-lines')).toHaveCount(0);
    await expect(await walletBalance(page)).toContainText('1,490.00');
  });
}

test('a move to another income restarts the return form (ADR-047)', async ({ page }) => {
  const t = (key: Key) => translate('en', key);
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  await add(page, 'en', 'income', '300');
  await page.getByRole('link', { name: t('incomeReturn.action'), exact: true }).click();
  await expect(page.getByTestId('income-returnable')).toContainText('300.00');
  const first = page.url();
  await add(page, 'en', 'income', '700');
  await page.getByRole('link', { name: t('incomeReturn.action'), exact: true }).click();
  await expect(page.getByTestId('income-returnable')).toContainText('700.00');

  // Typed on the second income, then the address moves to the first: the form starts again.
  await page.getByLabel(t('incomeReturn.amount'), { exact: false }).fill('250');
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, new URL(first).hash);
  await expect(page.getByTestId('income-returnable')).toContainText('300.00');
  await expect(page.getByLabel(t('incomeReturn.amount'), { exact: false })).toHaveValue('');
  await page.getByLabel(t('incomeReturn.amount'), { exact: false }).fill('50');
  await page.getByRole('button', { name: t('chargeReturn.review') }).click();
  await page.getByRole('button', { name: t('chargeReturn.confirm') }).click();

  // Only the first income has a return.
  await expect(page.getByTestId('detail-amount')).toContainText('300.00');
  await expect(page.getByTestId('income-return-row')).toHaveCount(1);
  await expect(page.getByTestId('income-returnable')).toContainText('250.00');
});
