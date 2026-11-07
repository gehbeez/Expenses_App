import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, onboard, test, tr } from './fixtures.ts';

// Batch 3: EP-049 incomplete-report notice, EP-051 indicators and wallet classification (D1),
// EP-052 currency facet (D5). Moves use in-app links (WebKit here drops storage on a reload).

const NBSP = ' ';

async function tab(page: Page, id: 'home' | 'budget' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function addWallet(
  page: Page,
  name: string,
  type: string,
  currency: string,
  opening: string,
) {
  await tab(page, 'wallets');
  await page.locator('a[href="/wallets/new/"]').click();
  await page.locator('#wallet-name').fill(name);
  await page.locator('#wallet-type').selectOption(type);
  await page.locator('#wallet-currency').selectOption(currency);
  await page.locator('#wallet-opening').fill(opening);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByTestId('balance')).toBeVisible();
}

async function addEntry(page: Page, amount: string, category: string, income = false) {
  await tab(page, 'add');
  if (income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: category });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

const amount = (page: Page, testId: string) => page.getByTestId(testId).getByTestId('amount');

test('S02 indicators reconcile with wallets and budgets; S07 classification (EP-051)', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await addWallet(page, 'Deposit', 'bank', 'SAR', '500');
  // D1: restricted funds stay in holdings and leave available cash.
  await page.getByRole('button', { name: 'Edit details' }).click();
  await expect(page.getByRole('checkbox', { name: 'Counts as available cash' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Restricted funds' }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('form', { name: 'Edit details' })).toHaveCount(0);
  await addWallet(page, 'Gift card', 'other', 'SAR', '200');
  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByRole('checkbox', { name: 'Counts as available cash' }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('form', { name: 'Edit details' })).toHaveCount(0);
  // An `other` wallet left unclassified is never counted as available (DECISIONS.md).
  await addWallet(page, 'Voucher', 'other', 'SAR', '70');
  await addWallet(page, 'Card', 'credit', 'SAR', '-120');

  await tab(page, 'budget');
  await page.getByRole('link', { name: 'Create budget' }).first().click();
  await page.getByLabel('Name').fill('Food');
  await page.getByLabel('Monthly limit').fill('100');
  await page.getByRole('checkbox', { name: 'Groceries', exact: true }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-budget="Food"]')).toBeVisible();

  await addEntry(page, '85', 'Groceries');
  await addEntry(page, '300', 'Salary', true);
  await tab(page, 'home');

  // Cash 1,215 + Gift card 200; holdings add Deposit 500 and Voucher 70; credit stays apart.
  await expect(amount(page, 'balances-available')).toHaveText(`SAR${NBSP}1,415.00`);
  await expect(amount(page, 'balances-holdings')).toHaveText(`SAR${NBSP}1,985.00`);
  await expect(amount(page, 'balances-restricted')).toHaveText(`SAR${NBSP}500.00`);
  await expect(amount(page, 'balances-owed')).toHaveText(`SAR${NBSP}120.00`);
  await expect(amount(page, 'savings-net')).toHaveText(`SAR${NBSP}215.00`);
  await expect(page.getByTestId('savings-rate')).toContainText('71.67%');
  // Every wallet opened this month, so net cash flow is the closing balance of all of them.
  await expect(amount(page, 'savings-cashflow')).toHaveText(`SAR${NBSP}1,865.00`);
  await expect(page.getByTestId('tile-closing')).toContainText(`SAR${NBSP}1,865.00`);
  await expect(page.getByTestId('budgets-used')).toContainText('85% used');
  await expect(page.getByTestId('budgets-used')).toContainText('Approaching: 1');
  await expect(page.getByTestId('report-incomplete')).toHaveCount(0);

  // The budget figure matches S08.
  await page.getByTestId('widget-budgets').getByRole('link', { name: 'See budgets' }).click();
  await expect(page.locator('[data-budget="Food"]').getByTestId('budget-used')).toHaveText(
    '85% used',
  );
});

test('a widget without data is not shown', async ({ page }) => {
  await onboard(page, { opening: '10' });
  await page.getByTestId('checklist').getByRole('button').click();
  await expect(page.getByTestId('widget-balances')).toBeVisible();
  await expect(page.getByTestId('widget-budgets')).toHaveCount(0);
  await expect(page.getByTestId('balances-restricted')).toHaveCount(0);
  await expect(page.getByTestId('balances-owed')).toHaveCount(0);
});

// ADR-018: a record a newer app wrote is copied into storage with a higher schema version.
for (const language of ['en', 'ar'] as const) {
  test(`reports name a record they cannot read (EP-049, ${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '1000' });
    await tab(page, 'add');
    await page.locator('#tx-amount').fill('40');
    await page.locator('#tx-category').selectOption({ index: 1 });
    await page.locator('form button[type="submit"]').first().click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await page.evaluate(async () => {
      const profile = window.localStorage.getItem('ep.activeProfileId');
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(`expense-planner-${String(profile)}`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error('cannot open'));
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('transactions', 'readwrite');
        const store = transaction.objectStore('transactions');
        const all = store.getAll();
        all.onsuccess = () => {
          const [first] = all.result as Record<string, unknown>[];
          store.add({ ...first, id: '00000000-0000-4000-8000-00000000f201', schemaVersion: 99 });
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(new Error('cannot write'));
      });
      database.close();
    });
    // A save commits, so S02 reads storage again.
    await tab(page, 'add');
    await page.locator('#tx-amount').fill('1');
    await page.locator('#tx-category').selectOption({ index: 1 });
    await page.locator('form button[type="submit"]').first().click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await tab(page, 'home');
    const notice = page.getByTestId('report-incomplete');
    await expect(notice).toHaveText(tr(language, 'report.incomplete'));
    // The figures leave the unreadable record out: 1,000 - 40 - 1.
    await expect(page.getByTestId('tile-closing')).toContainText('959.00');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await tab(page, 'budget');
    await expect(page.getByTestId('report-incomplete')).toBeVisible();
    await tab(page, 'more');
    await page.getByRole('link', { name: tr(language, 'screen.S10') }).click();
    await expect(page.locator('[data-screen-id="S10"]')).toBeVisible();
    await expect(page.getByTestId('report-incomplete')).toBeVisible();
  });
}

test('S19 filters by currency, and a drill-down carries its currency (EP-052)', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await addWallet(page, 'Travel', 'cash', 'USD', '100');
  await addEntry(page, '30', 'Groceries');
  await tab(page, 'add');
  await page.locator('#tx-wallet').selectOption({ label: 'Travel (USD)' });
  await page.getByLabel('Amount').fill('7');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Groceries' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  await tab(page, 'more');
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  const rows = page.getByTestId('history-row');
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.locator('[data-screen-id="S19"]');
  await sheet.getByRole('checkbox', { name: 'USD', exact: true }).check();
  await sheet.getByRole('button', { name: 'Apply' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('7.00');
  await expect(page).toHaveURL(/currency=USD/);

  // S02 shows SAR; its expense tile opens SAR expenses only.
  await tab(page, 'home');
  await page.getByTestId('tile-expense').click();
  await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  await expect(page).toHaveURL(/currency=SAR/);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('30.00');
});
