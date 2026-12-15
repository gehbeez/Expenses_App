import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, pickCategory, pickWallet, test } from './fixtures.ts';
import { tab } from './routes.ts';

// EP-017 PR B (ADR-052): S04 "Pay from several wallets", S05's purchase section and receipt
// card, S18 receipt lines with Save draft and Confirm, S03 marks, and Delete whole purchase.
// A receipt posts nothing; Confirm sets the payments' categories. Offline, English and Arabic.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

async function addWallet(page: Page, name: string, opening: string) {
  await tab(page, 'wallets');
  await page.locator('a[href="/wallets/new/"]').first().click();
  await page.locator('#wallet-name').fill(name);
  await page.locator('#wallet-type').selectOption('bank');
  await page.locator('#wallet-opening').fill(opening);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByTestId('balance')).toBeVisible();
}

async function balanceOf(page: Page, name: string) {
  await tab(page, 'wallets');
  await page.locator('.wallet-row', { hasText: name }).first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  return page.getByTestId('balance');
}

const names = {
  en: { cash: 'Cash', groceries: 'Groceries', shopping: 'Shopping' },
  ar: { cash: 'نقد', groceries: 'البقالة', shopping: 'التسوق' },
} as const;

for (const language of ['en', 'ar'] as const satisfies readonly Language[]) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);
  const n = names[language];

  /** S04: 60 from Cash and 40 from Bank, one category for the purchase; stays on its S05. */
  async function buyFromTwo(page: Page, check = false) {
    await onboard(page, { language, opening: '1000' });
    await addWallet(page, 'Bank', '2000');
    await goOffline(page);
    await tab(page, 'add');
    await page.getByTestId('purchase-toggle').click();
    await pickWallet(page, n.cash, 'purchase-wallet-0');
    await page.locator('#purchase-amount-0').fill('60');
    await pickWallet(page, 'Bank', 'purchase-wallet-1');
    await page.locator('#purchase-amount-1').fill('40');
    await expect(page.getByTestId('purchase-total')).toContainText('100.00');
    await pickCategory(page, n.groceries);
    if (check) {
      await expect(page.getByTestId('purchase-no-template')).toBeVisible();
      await axe(page);
    }
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('purchase-section')).toBeVisible();
  }

  test(`a purchase from two wallets with a confirmed receipt (${language})`, async ({ page }) => {
    await buyFromTwo(page, true);

    // S05: the purchase section lists both payments and the original amount.
    await expect(page.getByTestId('purchase-payment')).toHaveCount(2);
    await expect(page.getByTestId('purchase-original')).toContainText('100.00');
    await axe(page);

    // S18: two items that add up, Confirm reviews the categories first.
    await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S18"]')).toBeVisible();
    await page.locator('#receipt-merchant').fill('Market');
    await page.locator('#receipt-description-0').fill('Milk');
    await page.locator('#receipt-unitPrice-0').fill('70');
    await expect(page.getByTestId('receipt-left')).toContainText('30.00');
    await expect(page.getByRole('button', { name: t('receipt.confirm') })).toBeDisabled();
    await page.getByRole('button', { name: t('receipt.add.item') }).click();
    await page.locator('#receipt-description-1').fill('Soap');
    await page.locator('#receipt-unitPrice-1').fill('30');
    await pickCategory(page, n.shopping, 'receipt-category-1');
    await expect(page.getByTestId('receipt-left')).toHaveText(t('receipt.done'));
    await axe(page);
    await page.getByRole('button', { name: t('receipt.confirm') }).click();
    await expect(page.getByTestId('receipt-review')).toContainText(n.shopping);
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('receipt.confirm') })
      .click();

    // Back on S05: the receipt is confirmed; S03 marks both payments.
    await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.confirmed'));
    await tab(page, 'transactions');
    const rows = page.getByTestId('history-row');
    await expect(rows.filter({ hasText: t('txlist.purchase') })).toHaveCount(2);
    await expect(rows.filter({ hasText: t('txlist.receipt') })).toHaveCount(2);
    await axe(page);
  });

  test(`Delete whole purchase restores both wallets (${language})`, async ({ page }) => {
    await buyFromTwo(page);
    await page.getByRole('button', { name: t('tx.delete') }).click();
    await expect(page.getByText(t('purchase.deleteChoice'))).toBeVisible();
    await page.getByRole('button', { name: t('purchase.deleteAll') }).click();
    await expect(page.locator('[data-testid="purchase-payment"][data-voided]')).toHaveCount(2);
    // A deleted purchase says so, and keeps its original amount apart instead of a 0.00.
    await expect(page.getByTestId('purchase-deleted')).toContainText(t('purchase.deleted'));
    await expect(page.getByTestId('purchase-deleted-original')).toContainText('100.00');
    await expect(page.getByTestId('purchase-original')).toHaveCount(0);
    await axe(page);
    await expect(await balanceOf(page, 'Bank')).toContainText('2,000.00');
    await expect(await balanceOf(page, n.cash)).toContainText('1,000.00');
  });
}

test('a receipt on one expense: draft, Needs review after an edit, delete keeps the category', async ({
  page,
}) => {
  const t = (key: Key) => translate('en', key);
  await onboard(page, { opening: '1000' });
  await tab(page, 'add');
  await page.getByLabel(t('tx.amount')).fill('50');
  await pickCategory(page, 'Groceries');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

  await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
  await page.locator('#receipt-description-0').fill('Rice');
  await page.locator('#receipt-unitPrice-0').fill('25');
  await page.locator('#receipt-quantity-0').fill('2');
  await page.getByRole('button', { name: t('receipt.saveDraft') }).click();
  await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.draft'));

  await page.getByRole('link', { name: t('receipt.open') }).click();
  await page.getByRole('button', { name: t('receipt.confirm') }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('receipt.confirm') })
    .click();
  await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.confirmed'));

  // A changed amount leaves the receipt not matching what was paid.
  await page.getByRole('link', { name: t('tx.edit') }).click();
  await page.getByLabel(t('tx.amount')).fill('45');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.needsReview'));
  await axe(page);

  await page.getByRole('link', { name: t('receipt.open') }).click();
  await page.getByRole('button', { name: t('receipt.delete') }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('receipt.delete') })
    .click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('receipt-card')).toHaveCount(0);
  await expect(page.getByText('Groceries').first()).toBeVisible();
});

/** Receipts and transactions as stored, versions included, so any write shows (ADR-047). */
async function stored(page: Page) {
  return page.evaluate(async () => {
    const profile = String(window.localStorage.getItem('ep.activeProfileId'));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(`expense-planner-${profile}`);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('cannot open'));
    });
    const all = (store: string) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result as Record<string, unknown>[]);
        request.onerror = () => reject(new Error(store));
      });
    const result = {
      receipts: (await all('receipts')).map(
        (r) => `${String(r.transactionId)} v${String(r.version)}`,
      ),
      transactions: (await all('transactions'))
        .map((r) => `${String(r.amountMinor)} ${String(r.status)} v${String(r.version)}`)
        .sort(),
    };
    db.close();
    return result;
  });
}

/** A move made by the app's router, as a link does. */
const push = (page: Page, href: string) =>
  page.evaluate((to) => {
    (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push(to);
  }, href);

test('ADR-047: S18 and Delete whole purchase stay with the record they opened on', async ({
  page,
}) => {
  const t = (key: Key) => translate('en', key);
  await onboard(page, { opening: '1000' });
  await addWallet(page, 'Bank', '2000');
  const expense = async (amount: string) => {
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill(amount);
    await pickCategory(page, 'Groceries');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    return new URL(page.url()).hash.match(/id=([0-9a-f-]+)/)?.[1] ?? '';
  };
  const first = await expense('50');
  const second = await expense('30');

  // A receipt typed for the first expense is never saved on the second after a move.
  await push(page, `/transaction/receipt/#id=${first}`);
  await page.locator('#receipt-description-0').fill('Rice');
  await page.locator('#receipt-unitPrice-0').fill('50');
  const before = await stored(page);
  await push(page, `/transaction/receipt/#id=${second}`);
  await expect(page.locator('#receipt-description-0')).toHaveValue('');
  expect(await stored(page)).toEqual(before);
  await page.goBack();
  await expect(page.locator('#receipt-description-0')).toHaveValue('');
  expect(await stored(page)).toEqual(before);

  // Delete whole purchase opened on a payment closes when another record is shown.
  await tab(page, 'add');
  await page.getByTestId('purchase-toggle').click();
  await pickWallet(page, 'Cash', 'purchase-wallet-0');
  await page.locator('#purchase-amount-0').fill('6');
  await pickWallet(page, 'Bank', 'purchase-wallet-1');
  await page.locator('#purchase-amount-1').fill('4');
  await pickCategory(page, 'Groceries');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.getByTestId('purchase-section')).toBeVisible();
  await page.getByRole('button', { name: t('tx.delete') }).click();
  await expect(page.getByRole('button', { name: t('purchase.deleteAll') })).toBeVisible();
  const withPurchase = await stored(page);
  await push(page, `/transaction/#type=transaction&id=${first}`);
  await expect(page.getByRole('button', { name: t('purchase.deleteAll') })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('purchase-section')).toBeVisible();
  await expect(page.getByRole('button', { name: t('purchase.deleteAll') })).toHaveCount(0);
  expect(await stored(page)).toEqual(withPurchase);
});
