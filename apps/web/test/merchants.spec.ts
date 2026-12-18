import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-045 (ADR-053): S31 merchants and S32 products, the merchant on S04, S05, S03 and S19, and
// the merchant and product pickers on S18. Offline, in both languages. A merchant posts
// nothing; S31's figures equal the S03 list filtered to the merchant; prices come from
// confirmed receipts, per currency and unit.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

const sheet = (page: Page) => page.locator('dialog.sheet[open]');
const groceries = { en: 'Groceries', ar: 'البقالة' } as const;

for (const language of ['en', 'ar'] as const satisfies readonly Language[]) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  /** S04: an expense at a merchant, added from the picker's search the first time. */
  async function expenseAt(page: Page, amount: string, merchant: string) {
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill(amount);
    await pickCategory(page, groceries[language]);
    await moreDetails(page);
    await page.locator('main #tx-merchant').click();
    await sheet(page).getByRole('searchbox').fill(merchant);
    const add = sheet(page).getByRole('button', {
      name: t('merchant.addNamed', { name: merchant }),
    });
    if (await add.isVisible()) await add.click();
    else await sheet(page).getByRole('button', { name: merchant, exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator('main #tx-merchant')).toContainText(merchant);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await expect(page.getByTestId('detail-merchant')).toHaveText(merchant);
  }

  test(`EP-045 (${language}): merchant spending on S31 matches S03, offline`, async ({ page }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await expenseAt(page, '70', 'Corner Shop');
    await axe(page);
    await expenseAt(page, '30', 'Corner Shop');

    // S31: one merchant (no duplicate from the second expense), 100.00 this month.
    await more(page, 'merchants');
    await expect(page.locator('[data-screen-id="S31"]')).toBeVisible();
    await expect(page.getByTestId('merchant-row')).toHaveCount(1);
    await expect(page.getByTestId('merchant-month')).toContainText('100.00');
    await axe(page);

    // Detail: the month's figure opens S03 with the merchant chip and exactly its two rows.
    await page.getByRole('link', { name: 'Corner Shop' }).click();
    await expect(page.locator('[data-screen-id="S31"] h1')).toHaveText('Corner Shop');
    await expect(page.getByTestId('merchant-spending-month')).toContainText('100.00');
    await expect(page.getByTestId('merchant-transaction')).toHaveCount(2);
    await axe(page);
    await page.getByTestId('merchant-spending-month').getByRole('link').click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await expect(page.locator('.history-chips')).toContainText('Corner Shop');

    // Linking posted nothing: the wallet fell by the two expenses only.
    await tab(page, 'wallets');
    await expect(page.locator('.wallet-row').first()).toContainText('900.00');
  });

  test(`EP-045 (${language}): a confirmed receipt with a product gives S32 its price`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await expenseAt(page, '70', 'Corner Shop');

    // S18: the merchant is preselected from the expense; the item gets a product from its
    // description, then 2 kg at 35.
    await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S18"]')).toBeVisible();
    await expect(page.locator('main #receipt-merchant-pick')).toContainText('Corner Shop');
    await page.locator('#receipt-description-0').fill('Rice');
    await page.locator('main #receipt-product-0').click();
    await expect(sheet(page).getByRole('searchbox')).toHaveValue('Rice');
    await sheet(page)
      .getByRole('button', { name: t('product.addNamed', { name: 'Rice' }) })
      .click();
    await expect(page.locator('main #receipt-product-0')).toContainText('Rice');
    await page.locator('#receipt-quantity-0').fill('2');
    await page.locator('#receipt-unit-0').fill('kg');
    await page.locator('#receipt-unitPrice-0').fill('35');
    await expect(page.getByTestId('receipt-left')).toHaveText(t('receipt.done'));
    await axe(page);
    await page.getByRole('button', { name: t('receipt.confirm') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('receipt.confirm') })
      .click();
    await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.confirmed'));

    // S32: 35.00 per kg, latest and lowest; S31's detail lists the product.
    await more(page, 'products');
    await expect(page.getByTestId('product-latest')).toContainText('35.00');
    await axe(page);
    await page.getByRole('link', { name: 'Rice' }).click();
    await expect(page.getByTestId('price-latest')).toContainText('35.00');
    await expect(page.getByTestId('price-lowest')).toContainText('Corner Shop');
    await expect(page.getByTestId('price-point')).toHaveCount(1);
    await axe(page);
    await more(page, 'merchants');
    await page.getByRole('link', { name: 'Corner Shop' }).click();
    await expect(page.getByTestId('merchant-product')).toContainText('Rice');
  });

  test(`EP-045 (${language}): a receipt name is offered, added, and a delete keeps money`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('40');
    await pickCategory(page, groceries[language]);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
    await page.locator('#receipt-merchant').fill('Bakery');
    await page.locator('#receipt-description-0').fill('Bread');
    await page.locator('#receipt-unitPrice-0').fill('40');
    await page.getByRole('button', { name: t('receipt.saveDraft') }).click();
    await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.draft'));

    // M3: the typed name is a suggestion; adding it creates the merchant only.
    await more(page, 'merchants');
    await expect(page.getByTestId('merchant-suggestion')).toHaveText(/Bakery/);
    await axe(page);
    await page
      .getByTestId('merchant-suggestion')
      .getByRole('button', { name: t('merchant.addAsMerchant') })
      .click();
    await expect(page.getByTestId('merchant-row')).toHaveCount(1);
    await expect(page.getByTestId('merchant-suggestions')).toHaveCount(0);

    // Delete: confirmed, and the wallet keeps its balance.
    await page.getByRole('link', { name: 'Bakery' }).click();
    await page.getByTestId('merchant-delete').click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('merchant.delete') })
      .click();
    await expect(page.locator('[data-screen-id="S31"] h1')).toHaveText(t('screen.S31'));
    await tab(page, 'wallets');
    await expect(page.locator('.wallet-row').first()).toContainText('960.00');
  });
}
