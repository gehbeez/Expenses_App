import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-063 PR B (ADR-025): refund screens, offline, in both languages.

const NBSP = ' ';
const tab = (page: Page, id: 'home' | 'add' | 'wallets' | 'more') =>
  page.locator(`[data-tab="${id}"]`).click();

async function addExpense(page: Page, language: Language, amount: string, category: string) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await page.getByLabel(t('tx.amount')).fill(amount);
  await page.getByLabel(t('tx.category'), { exact: true }).selectOption({ label: category });
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

const balanceOf = async (page: Page, language: Language) => {
  await tab(page, 'wallets');
  await page.locator('.wallet-row').first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  void language;
  return page.getByTestId('balance');
};

for (const [language, category] of [
  ['en', 'Groceries'],
  ['ar', 'البقالة'],
] as const) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);

  test(`refund from S05 (${language}): partial, then deleted, with every figure following`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '500' });
    await goOffline(page);
    await addExpense(page, language, '100', category);

    await page.getByRole('link', { name: t('refund.add'), exact: true }).click();
    await expect(page.locator('[data-variant="refund"]')).toBeVisible();
    await expect(page.getByTestId('refund-refundable')).toContainText('100.00');
    await page.getByLabel(t('refund.amount')).fill('120');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('.field-error')).toHaveText(t('refund.error.overCap'));
    await page.getByLabel(t('refund.amount')).fill('30');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"][data-variant="refund"]')).toBeVisible();
    await expect(page.getByTestId('detail-amount')).toContainText('30.00');

    await expect(await balanceOf(page, language)).toContainText('430.00');
    await expect(page.locator('[data-kind="refund"]')).toBeVisible();

    await tab(page, 'home');
    const tile = page.getByTestId('tile-expense');
    await expect(tile).toContainText(t('report.net'));
    await expect(tile).toContainText('70.00');
    await expect(tile.getByTestId('refund-lines')).toContainText('100.00');
    await expect(tile.getByTestId('refund-lines')).toContainText('30.00');
    await expect(page.getByTestId('tile-income')).toContainText('0.00');

    await tile.click();
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    const row = page.locator('[data-testid="history-row"][data-type="refund"]');
    await expect(row).toContainText(t('tx.type.refund'));
    await expect(page.getByTestId('day-refunds')).toContainText('30.00');

    await row.getByRole('link').click();
    await page.getByRole('button', { name: t('refund.delete') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('refund.delete') })
      .click();
    await expect(page.locator('.badge-voided')).toBeVisible();
    await expect(await balanceOf(page, language)).toContainText('400.00');
    await tab(page, 'home');
    await expect(page.getByTestId('tile-expense')).toContainText('100.00');
    await expect(page.getByTestId('refund-lines')).toHaveCount(0);
  });
}

test('an expense is protected while refunds are active; S05 lists them', async ({ page }) => {
  await onboard(page, { opening: '500' });
  await addExpense(page, 'en', '100', 'Groceries');
  const expense = page.url();
  await page.getByRole('link', { name: 'Refund', exact: true }).click();
  await page.getByLabel('Amount returned to the wallet').fill('30');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('link', { name: 'Open original expense' }).click();
  await expect(page).toHaveURL(expense);
  const summary = page.getByTestId('refund-summary');
  await expect(summary.getByTestId('refunded')).toContainText('30.00');
  await expect(summary.getByTestId('refundable')).toContainText('70.00');
  await expect(summary.getByTestId('refund-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.field-error')).toContainText('This has refunds');
});

test('an unlinked refund from S04 links later, with a warning, and posts nothing', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await addExpense(page, 'en', '100', 'Groceries');
  await tab(page, 'add');
  await page.getByRole('radio', { name: 'Refund' }).click();
  await expect(page.locator('[data-variant="refund"]')).toBeVisible();
  await page.getByLabel('Amount returned to the wallet').fill('25');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.field-error')).toHaveText('Choose a category.');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Transport' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('refund-unlinked')).toBeVisible();
  await page.getByRole('button', { name: 'Link to an expense' }).click();
  await expect(page.getByTestId('refund-link-warning')).toContainText('is not kept');
  await page.getByRole('button', { name: 'Link to an expense' }).last().click();
  await expect(page.locator('.field-error')).toHaveText('Choose an expense.');
  await page.getByLabel('Choose the expense').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Link to an expense' }).last().click();
  await expect(page.getByTestId('refund-unlinked')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open original expense' })).toBeVisible();
  await expect(page.locator('.fact', { hasText: 'Category' })).toContainText('Groceries');
  await expect(await balanceOf(page, 'en')).toContainText('425.00');
  await expect(page.locator('[data-kind="refund"]')).toHaveCount(1);
});

test('across currencies a rate fills the applied amount, and the wallet sees only cash', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await tab(page, 'wallets');
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByLabel('Name').fill('Travel');
  await page.getByLabel('Currency').selectOption('USD');
  await page.getByLabel('Opening balance').fill('0');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Travel' })).toBeVisible();
  await addExpense(page, 'en', '100', 'Groceries');
  await page.getByRole('link', { name: 'Refund', exact: true }).click();
  await page.getByLabel('Wallet', { exact: true }).selectOption({ label: 'Travel (USD)' });
  await page.getByLabel('Amount returned to the wallet').fill('10');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.field-error')).toContainText('different currencies');
  await page.getByLabel(/^Rate:/).fill('3.75');
  await expect(page.getByTestId('refund-applied-preview')).toContainText('37.50');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('refund-applied')).toContainText('37.50');
  await expect(page.getByTestId('rate')).toContainText('3.75');
  await expect(page.getByTestId('detail-amount')).toContainText('$10.00');
  await tab(page, 'home');
  await expect(page.getByTestId('tile-expense')).toContainText('62.50');
});

test('a transfer with fee refunds asks first, then voids everything together', async ({ page }) => {
  await onboard(page, { opening: '500' });
  await tab(page, 'wallets');
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByLabel('Name').fill('Bank');
  await page.getByLabel('Currency').selectOption('SAR');
  await page.getByLabel('Opening balance').fill('0');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bank' })).toBeVisible();
  await tab(page, 'add');
  await page.getByRole('radio', { name: 'Transfer' }).click();
  await page.getByLabel('Amount').fill('100');
  await page.getByLabel('From wallet').selectOption({ label: 'Cash (SAR)' });
  await page.getByLabel('To wallet').selectOption({ label: 'Bank (SAR)' });
  await page.getByLabel('Fee (optional)').fill('5');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  const transfer = page.url();

  await tab(page, 'more');
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await page.getByRole('link', { name: 'Transfer fee' }).click();
  await page.getByRole('link', { name: 'Refund', exact: true }).click();
  await page.getByLabel('Wallet', { exact: true }).selectOption({ label: 'Cash (SAR)' });
  await page.getByLabel('Amount returned to the wallet').fill('5');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"][data-variant="refund"]')).toBeVisible();

  await tab(page, 'more');
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  // S03 first shows its cached list from before the refund, then the refetch adds the refund
  // row on top and shifts the rows. Clicking before that could land on the moving list and
  // be lost (the EP-027 to EP-022 Firefox flake), so wait for the current list.
  await expect(page.getByTestId('history-row')).toHaveCount(3);
  await page.locator('[data-testid="history-row"][data-type="transfer"]').getByRole('link').click();
  await expect(page).toHaveURL(transfer);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('also deletes those refunds');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.badge-voided')).toBeVisible();
  await tab(page, 'wallets');
  await page.locator('.wallet-row[data-wallet="Cash"]').getByRole('link').click();
  await expect(page.getByTestId('balance')).toHaveText(`SAR${NBSP}500.00`);
});

test('refunds above a month’s expenses show negative net, budget at 0%, no share bar', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await addExpense(page, 'en', '10', 'Groceries');
  await tab(page, 'add');
  await page.getByRole('radio', { name: 'Refund' }).click();
  await page.getByLabel('Amount returned to the wallet').fill('40');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Groceries' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('refund-unlinked')).toBeVisible();

  await tab(page, 'home');
  await expect(page.getByTestId('tile-expense')).toContainText('-');
  await expect(page.getByTestId('tile-expense')).toContainText('30.00');
  await expect(page.locator('li[data-category="Groceries"] .bar')).toHaveCount(0);

  await page.locator('[data-tab="budget"]').click();
  await page.getByRole('link', { name: 'Create budget' }).first().click();
  await page.getByLabel('Name').fill('Food');
  await page.getByLabel('Monthly limit').fill('100');
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const card = page.locator('[data-budget="Food"]');
  await expect(card.getByTestId('budget-spent')).toContainText('30.00');
  await expect(card.getByTestId('budget-spent')).toContainText('-');
  await expect(card.getByTestId('budget-refunds')).toContainText('40.00');
  await expect(card.getByTestId('budget-gross')).toContainText('10.00');
  await expect(card).toContainText('0%');
});

for (const language of ['en', 'ar'] as const) {
  test(`axe (${language}): the refund form and detail have no violations`, async ({ page }) => {
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await onboard(page, { language, opening: '500' });
    await addExpense(page, language, '100', language === 'en' ? 'Groceries' : 'البقالة');
    await page.getByRole('link', { name: t('refund.add'), exact: true }).click();
    await expect(page.locator('[data-variant="refund"]')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByLabel(t('refund.amount')).fill('30');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"][data-variant="refund"]')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
