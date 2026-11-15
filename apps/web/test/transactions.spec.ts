import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-010: S04 transaction editor and S05 detail. Done-when: AT-01 and AT-02 pass offline.
// The page is loaded online first (offline loading needs EP-031); everything after that runs
// with the network off. Moves use in-app links (WebKit here drops storage between loads).

const NBSP = ' ';

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function openWallet(page: Page, name: string) {
  await tab(page, 'wallets');
  await page.locator(`.wallet-row[data-wallet="${name}"]`).getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function addWallet(page: Page, name: string, opening: string, currency = 'SAR') {
  await tab(page, 'wallets');
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Currency').selectOption(currency);
  await page.getByLabel('Opening balance').fill(opening);
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function addExpense(page: Page, amount: string, category = 'Groceries') {
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Category').selectOption({ label: category });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

const balance = (page: Page) => page.getByTestId('balance');

async function addLocalizedUsdWallet(page: Page, language: 'en' | 'ar') {
  await tab(page, 'wallets');
  await page.getByRole('link', { name: translate(language, 'wallets.add') }).click();
  await page.getByLabel(translate(language, 'wallet.name')).fill('Dollars');
  await page.getByLabel(translate(language, 'wallet.currency')).selectOption('USD');
  await page.getByLabel(translate(language, 'wallet.opening')).fill('100');
  await page.getByRole('button', { name: translate(language, 'onboarding.wallet.create') }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dollars' })).toBeVisible();
}

test('AT-01: a 50 SAR expense offline leaves 150 SAR and exactly one transaction', async ({
  page,
  context,
  browserName,
}) => {
  await onboard(page, { opening: '200' });
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await tab(page, 'wallets');
  await goOffline(page);

  await addExpense(page, '50');
  await expect(page.getByTestId('detail-amount')).toHaveText(`ExpenseSAR${NBSP}50.00`);
  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}150.00`);
  await expect(page.getByTestId('history').locator('.history-item')).toHaveCount(2);

  if (browserName !== 'webkit') {
    // "Force-close and reopen": reload the app (online, as offline loading is EP-031).
    await context.setOffline(false);
    await page.reload();
    await expect(balance(page)).toHaveText(`SAR${NBSP}150.00`);
    await expect(page.getByTestId('history').locator('.history-item')).toHaveCount(2);
  }
});

test('AT-02: a 40 SAR transfer offline moves money without income or expense', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await addWallet(page, 'Bank', '0');
  await goOffline(page);
  await page.getByRole('link', { name: 'Transfer' }).click();
  await expect(page.getByRole('radio', { name: 'Transfer' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByLabel('Amount').fill('40');
  await page.getByLabel('From wallet').selectOption({ label: 'Bank (SAR)' });
  await page.getByLabel('To wallet').selectOption({ label: 'Cash (SAR)' });
  await page.getByLabel('From wallet').selectOption({ label: 'Cash (SAR)' });
  await page.getByLabel('To wallet').selectOption({ label: 'Bank (SAR)' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Transfer' })).toBeVisible();

  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}60.00`);
  await expect(page.getByTestId('history').locator('.history-label').first()).toHaveText(
    'Transfer',
  );
  await openWallet(page, 'Bank');
  await expect(balance(page)).toHaveText(`SAR${NBSP}40.00`);
});

test('AT-06: an expense excluded from balance offline shows in history, keeps the balance and still counts in reports', async ({
  page,
}) => {
  await onboard(page, { opening: '200' });
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await tab(page, 'wallets');
  await goOffline(page);

  await tab(page, 'add');
  await page.getByLabel('Amount').fill('30');
  await page.getByLabel('Category').selectOption({ label: 'Groceries' });
  await page.getByLabel('Exclude from balance').check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByText('Excluded from balance')).toBeVisible();

  // The balance is unchanged, and the entry is in the wallet history and in S03.
  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}200.00`);
  await expect(page.getByTestId('history').locator('.history-item')).toHaveCount(2);
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await expect(page.getByTestId('history-row')).toHaveCount(1);
  await expect(page.getByTestId('history-row')).toContainText('30.00');

  // Reports include it by default (DECISIONS.md, 2026-11-03).
  await tab(page, 'home');
  await expect(page.getByTestId('tile-expense')).toContainText('30.00');
});

test('records a fee and a transfer between currencies with its rate', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await addWallet(page, 'Travel', '0', 'USD');
  await openWallet(page, 'Cash');
  await page.getByRole('link', { name: 'Transfer' }).click();
  await page.getByLabel('Amount').fill('37.5');
  await page.getByLabel('To wallet').selectOption({ label: 'Travel (USD)' });
  await page.getByLabel('Amount received').fill('10');
  await expect(page.getByTestId('rate')).toHaveText('Rate: 1 SAR = 0.266667 USD');
  await page.getByLabel('Fee (optional)').fill('2');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // The form shows the rate too, so wait for S05: moving on during the save loses the tap on
  // Wallets when the app then opens the saved transfer.
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('rate')).toHaveText('Rate: 1 SAR = 0.266667 USD');
  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}60.50`);
  await openWallet(page, 'Travel');
  await expect(balance(page)).toHaveText(`$10.00`);
});

for (const language of ['en', 'ar'] as const) {
  test(`EP-079 (${language}): one transaction date; audit values stay behind a section`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '200' });
    await tab(page, 'add');
    await page.getByLabel(translate(language, 'tx.amount')).fill('20');
    await page.getByLabel(translate(language, 'tx.category')).selectOption({ index: 1 });
    await expect(page.locator('input[type="datetime-local"]')).toHaveCount(1);
    await page.getByLabel(translate(language, 'tx.dateTime')).fill('2026-01-15T08:00');
    await page
      .getByRole('button', { name: translate(language, 'common.save'), exact: true })
      .click();
    const s05 = page.locator('[data-screen-id="S05"]');
    await expect(s05.getByText(translate(language, 'tx.dateTime'))).toBeVisible();
    // The past date is what S05 shows; the saving time is not 15 January.
    const audit = page.getByTestId('audit-information');
    const created = audit.getByText(translate(language, 'tx.created'), { exact: true });
    await expect(created).toBeHidden();
    await audit.locator('summary').click();
    await expect(created).toBeVisible();
    await expect(audit.getByText(translate(language, 'tx.localOnly'))).toBeVisible();
    await expect(
      s05.locator('.fact').filter({ hasText: translate(language, 'tx.dateTime') }),
    ).toContainText('2026');
    await expect(
      s05.locator('.fact').filter({ hasText: translate(language, 'tx.dateTime') }),
    ).toContainText(language === 'en' ? 'Jan' : 'يناير');
    await expect(audit.locator('.fact').first()).not.toContainText(
      language === 'en' ? 'Jan' : 'يناير',
    );
  });
}

test('edits, duplicates with today’s date, and deletes (voids) an entry', async ({ page }) => {
  await onboard(page, { opening: '200' });
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('20');
  await page.getByLabel('Category').selectOption({ label: 'Groceries' });
  await page.getByLabel('Transaction date').fill('2026-01-15T08:00');
  await page.getByLabel('Priority (optional)').selectOption('essential');
  await page.getByLabel('Note (optional)').fill('market');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Essential')).toBeVisible();

  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit entry' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Transfer' })).toBeDisabled();
  await page.getByLabel('Amount').fill('25');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Edited', { exact: true })).toBeVisible();
  await expect(page.getByTestId('detail-amount')).toContainText(`SAR${NBSP}25.00`);

  await page.getByRole('link', { name: 'Duplicate' }).click();
  await expect(page.getByLabel('Note (optional)')).toHaveValue('market');
  await expect(page.getByLabel('Transaction date')).not.toHaveValue('2026-01-15T08:00');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('The wallet balance is restored');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Deleted', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);

  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}175.00`);
});

/** Reversal and posting rows on S07, as text, so a test can compare them before and after. */
const historyRows = (page: Page) => page.getByTestId('history').locator('li').allInnerTexts();

test('EP-036: note, category and unchanged saves add no ledger rows; an amount edit still does', async ({
  page,
}) => {
  await onboard(page, { opening: '200' });
  await goOffline(page);
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('20');
  await page.getByLabel('Category').selectOption({ label: 'Groceries' });
  await page.getByLabel('Note (optional)').fill('market');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}180.00`);
  const before = await historyRows(page);
  expect(before.length).toBeGreaterThan(0);

  const openEntry = async () => {
    await page.getByTestId('history').getByRole('link').first().click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  };
  const edit = async () => {
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit entry' })).toBeVisible();
  };
  const save = async () => {
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  };

  // A save with no changes: S05 opens, not marked as edited.
  await openEntry();
  await edit();
  await save();
  await expect(page.getByText('Edited', { exact: true })).toHaveCount(0);
  await openWallet(page, 'Cash');
  expect(await historyRows(page)).toEqual(before);

  // A note change: Edited on S05, the same S07 rows and balance.
  await openEntry();
  await edit();
  await page.getByLabel('Note (optional)').fill('corner shop');
  await save();
  await expect(page.getByText('Edited', { exact: true })).toBeVisible();
  await expect(page.locator('main')).toContainText('corner shop');
  await openWallet(page, 'Cash');
  expect(await historyRows(page)).toEqual(before);
  await expect(balance(page)).toHaveText(`SAR${NBSP}180.00`);

  // A category change: S05 shows it, S07 gains no rows, the balance stays.
  await openEntry();
  await edit();
  await page.getByLabel('Category').selectOption({ label: 'Dining out' });
  await save();
  await expect(page.locator('main')).toContainText('Dining out');
  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}180.00`);
  await expect(page.getByText('Reversal', { exact: true })).toHaveCount(0);
  const rowsAfter = await historyRows(page);
  expect(rowsAfter.length).toBe(before.length);

  // An amount change still posts a reversal and a replacement.
  await openEntry();
  await edit();
  await page.getByLabel('Amount').fill('30');
  await save();
  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}170.00`);
  expect((await historyRows(page)).length).toBe(before.length + 2);
  await expect(page.getByText('Reversal').first()).toBeVisible();
});

test('EP-036 in Arabic: a note edit adds no ledger rows and shows Edited', async ({ page }) => {
  await onboard(page, { language: 'ar', opening: '200' });
  await tab(page, 'add');
  await page.getByLabel('المبلغ').fill('20');
  await page.getByLabel('الفئة').selectOption({ label: 'البقالة' });
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  const edited = translate('ar', 'tx.edited');
  await expect(page.getByText(edited, { exact: true })).toHaveCount(0);

  await page.getByRole('link', { name: translate('ar', 'tx.edit') }).click();
  await page.getByLabel(translate('ar', 'tx.note')).fill('ملاحظة');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.getByText(edited, { exact: true })).toBeVisible();
  await expect(page.locator('main')).toContainText('ملاحظة');
  await expect(page.getByTestId('detail-amount')).toContainText(`20.00${NBSP}ر.س.`);
  await expect(page.locator('main')).not.toContainText(translate('ar', 'history.reversal'));
});

test('EP-076: in an archived wallet a note edit posts nothing, and a move reverses and reposts', async ({
  page,
}) => {
  await onboard(page, { opening: '200' });
  await addWallet(page, 'Bank', '100');
  await addExpense(page, '20');
  await openWallet(page, 'Cash');
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('This wallet is archived.')).toBeVisible();
  const before = await historyRows(page);

  const openForEdit = async () => {
    await page.getByTestId('history').getByRole('link').first().click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit entry' })).toBeVisible();
  };
  const save = async () => {
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await expect(page.getByText('Edited', { exact: true })).toBeVisible();
  };
  // An archived wallet is listed inside the collapsed "Archived" section.
  const openArchivedCash = async () => {
    await tab(page, 'wallets');
    await page.getByText('Archived (1)').click();
    await page.locator('.wallet-row[data-wallet="Cash"]').getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Cash' })).toBeVisible();
  };

  await openForEdit();
  await page.getByLabel('Note (optional)').fill('kept after archive');
  await save();
  await expect(page.locator('main')).toContainText('kept after archive');
  await openArchivedCash();
  await expect(balance(page)).toHaveText(`SAR${NBSP}180.00`);
  expect(await historyRows(page)).toEqual(before);

  await openForEdit();
  await page.getByLabel('Wallet').selectOption({ label: 'Bank (SAR)' });
  await save();
  await expect(page.getByTestId('detail-amount')).toContainText('20.00');
  await openArchivedCash();
  await expect(balance(page)).toHaveText(`SAR${NBSP}200.00`);
  await expect(page.getByTestId('history')).toContainText('Reversal');
  await openWallet(page, 'Bank');
  await expect(balance(page)).toHaveText(`SAR${NBSP}80.00`);
});

test('EP-077: a wallet whose only transaction moved out can be archived but not deleted', async ({
  page,
}) => {
  await onboard(page, { opening: '200' });
  await addWallet(page, 'Bank', '100');
  await addExpense(page, '20');
  await openWallet(page, 'Cash');
  await page.getByTestId('history').getByRole('link').first().click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Wallet').selectOption({ label: 'Bank (SAR)' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Edited', { exact: true })).toBeVisible();

  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}200.00`);
  await expect(page.getByTestId('history')).toContainText('Reversal');
  await expect(page.getByRole('button', { name: 'Delete wallet' })).toHaveCount(0);
  await expect(page.getByText('This wallet has financial history')).toBeVisible();
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('This wallet is archived.')).toBeVisible();
});

for (const language of ['en', 'ar'] as const) {
  test(`EP-078 (${language}): a move to another currency is refused and changes nothing`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '200' });
    await addLocalizedUsdWallet(page, language);
    await tab(page, 'add');
    await page.getByLabel(translate(language, 'tx.amount')).fill('20');
    await page.getByLabel(translate(language, 'tx.category')).selectOption({ index: 1 });
    const saveButton = page.getByRole('button', {
      name: translate(language, 'common.save'),
      exact: true,
    });
    await saveButton.click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await page.getByRole('link', { name: translate(language, 'tx.edit') }).click();
    await page
      .getByLabel(translate(language, 'tx.wallet'))
      .selectOption({ label: 'Dollars (USD)' });
    await saveButton.click();
    await expect(page.getByText(translate(language, 'tx.error.moveCurrency'))).toBeVisible();
    await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
    await tab(page, 'wallets');
    await page.locator('.wallet-row[data-wallet="Dollars"]').getByRole('link').click();
    await expect(page.getByTestId('history')).not.toContainText(
      translate(language, 'history.reversal'),
    );
    await expect(balance(page)).toContainText('100.00');
  });
}

test('EP-076 in Arabic: a note edit in an archived wallet saves and shows Edited', async ({
  page,
}) => {
  await onboard(page, { language: 'ar', opening: '200' });
  await tab(page, 'add');
  await page.getByLabel('المبلغ').fill('20');
  await page.getByLabel('الفئة').selectOption({ label: 'البقالة' });
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  await tab(page, 'wallets');
  await page.locator('.wallet-row').first().getByRole('link').click();
  await page.getByRole('button', { name: translate('ar', 'wallet.archive') }).click();
  await expect(page.getByText(translate('ar', 'wallet.archivedNote'))).toBeVisible();
  await page.getByTestId('history').getByRole('link').first().click();
  await page.getByRole('link', { name: translate('ar', 'tx.edit') }).click();
  await page.getByLabel(translate('ar', 'tx.note')).fill('ملاحظة');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.getByText(translate('ar', 'tx.edited'), { exact: true })).toBeVisible();
  await expect(page.locator('main')).toContainText('ملاحظة');
  await expect(page.locator('main')).not.toContainText(translate('ar', 'history.reversal'));
});

test('shows the exclusion hint and explains invalid input', async ({ page }) => {
  await onboard(page, { opening: '200' });
  await tab(page, 'add');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.field-error')).toHaveText(
    'Enter an amount above zero, with up to 2 decimal places.',
  );
  await page.getByLabel('Amount').fill('5');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.field-error')).toHaveText('Choose a category.');
  await page.getByLabel('Category').selectOption({ label: 'Groceries' });
  await page.getByLabel('Exclude from balance').check();
  await expect(page.getByTestId('exclude-hint')).toHaveText(
    'The wallet balance does not change. This entry still counts in budgets and reports. Change this in Settings',
  );
  // EP-024: the hint links to the setting that decides it.
  await expect(page.getByTestId('exclude-hint').getByRole('link')).toHaveAttribute(
    'href',
    '/more/settings/',
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Excluded from balance')).toBeVisible();
  await openWallet(page, 'Cash');
  await expect(balance(page)).toHaveText(`SAR${NBSP}200.00`);
});

test('OFFLINE-CHAOS-1 offline part: 5 expenses, 2 edits, 1 delete', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await goOffline(page);
  for (const amount of ['10', '20', '30', '40', '50']) await addExpense(page, amount);

  await openWallet(page, 'Cash');
  const rows = page.getByTestId('history').locator('.history-item');
  await expect(rows).toHaveCount(6);
  // Newest first: 50, 40, 30, 20, 10, opening.
  for (const [row, amount] of [
    [4, '15'],
    [3, '25'],
  ] as const) {
    await openWallet(page, 'Cash');
    await rows.nth(row).getByRole('link').click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Amount').fill(amount);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Edited', { exact: true })).toBeVisible();
  }
  await openWallet(page, 'Cash');
  await rows.first().getByRole('link').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Deleted', { exact: true })).toBeVisible();

  await openWallet(page, 'Cash');
  // Wait for the refreshed history (change events refetch it) before counting.
  await expect(balance(page)).toHaveText(`SAR${NBSP}890.00`);
  await expect(rows).toHaveCount(11);
  const kinds = await page
    .getByTestId('history')
    .locator('.history-item')
    .evaluateAll((items) => items.map((i) => i.getAttribute('data-kind')));
  const count = (kind: string) => kinds.filter((k) => k === kind).length;
  expect([count('opening'), count('posting'), count('reversal')]).toEqual([1, 7, 3]);
  await expect(rows.first()).toContainText(`Balance after: SAR${NBSP}890.00`);
});

test('S04 and S05 in Arabic: right to left, Western digits', async ({ page }) => {
  await onboard(page, { language: 'ar', opening: '200' });
  await tab(page, 'add');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('معاملة جديدة');
  await page.getByLabel('المبلغ').fill('87.25');
  await page.getByLabel('الفئة').selectOption({ label: 'البقالة' });
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.getByTestId('detail-amount')).toContainText(`87.25${NBSP}ر.س.`);
  await expect(page.locator('main')).not.toContainText(/[٠-٩]/);
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S04 and S05 (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '200' });
    const check = async (where: string) => {
      // Analyse the settled page: Next restores the title just after a screen change.
      await expect(page).toHaveTitle(/\S/);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        results.violations,
        `${where}: ${JSON.stringify(results.violations, null, 1)}`,
      ).toEqual([]);
    };
    await tab(page, 'add');
    await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
    await check('S04 expense');
    await page.locator('#tx-amount').fill('5');
    await page.locator('#tx-category').selectOption({ index: 1 });
    await page.locator('input[type="checkbox"]').check();
    await check('S04 with hint');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await check('S05');
  });
}
