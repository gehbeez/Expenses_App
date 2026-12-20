import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-042 part 1 (ADR-019, ADR-023): S33 assets, the asset on S04 and S05, and S07's asset
// movements. Offline, in both languages. A purchase or sale moves the wallet only, never as
// income or expense; valuations, ownership changes and the S04 link post nothing.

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

  /** S33: adds a car bought for 210 from the only wallet, valued at 200, half yours. */
  async function addCar(page: Page) {
    await more(page, 'assets');
    await expect(page.locator('[data-screen-id="S33"]')).toBeVisible();
    await page
      .getByTestId('assets-empty')
      .getByRole('link', { name: t('asset.add') })
      .click();
    await page.getByLabel(t('asset.name')).fill('Car');
    await page.getByLabel(t('asset.value')).fill('200');
    await page.getByLabel(t('asset.ownership.yours')).fill('50');
    await page.getByLabel(t('asset.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.paid.input')).fill('210');
    await expect(page.getByTestId('asset-cash-effect')).toContainText('210.00');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S33"] h1')).toHaveText('Car');
  }

  const walletBalance = async (page: Page) => {
    await tab(page, 'wallets');
    return page.locator('.wallet-row').first();
  };

  test(`EP-042 (${language}): buy, value and sell an asset; the wallet moves, offline`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await addCar(page);
    await expect(page.getByTestId('asset-value')).toContainText('200.00');
    await expect(page.getByTestId('asset-share')).toContainText('100.00');
    await expect(page.getByTestId('asset-paid')).toContainText('210.00');
    await axe(page);

    // A valuation changes the estimate and posts nothing.
    await page.getByLabel(t('asset.valuation.value')).fill('180');
    await page.getByRole('button', { name: t('asset.valuation.add') }).click();
    await expect(page.getByTestId('asset-valuation')).toHaveCount(1);
    await expect(page.getByTestId('asset-value')).toContainText('180.00');
    await expect(page.getByTestId('asset-share')).toContainText('90.00');

    // The purchase left the wallet once: 1000 - 210.
    await expect(await walletBalance(page)).toContainText('790.00');

    // S07: the purchase row opens the asset.
    await page.locator('.wallet-row').first().click();
    await page.locator('[data-kind="assetBuy"] a').first().click();
    await expect(page.locator('[data-screen-id="S33"] h1')).toHaveText('Car');

    // Sold for 230: cash back into the wallet, a gain of 20 shown, never income.
    await page.getByTestId('asset-sell').click();
    await page.getByLabel(t('asset.sell.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.sell.gross')).fill('230');
    await page.getByRole('button', { name: t('asset.sell.confirmSold') }).click();
    await expect(page.getByTestId('asset-state')).toHaveText(t('asset.state.sold'));
    await expect(page.getByTestId('asset-gain')).toContainText('20.00');
    await axe(page);
    await expect(await walletBalance(page)).toContainText('1,020.00');

    // S33 lists it under "Sold or closed"; undoing the sale takes the cash back.
    await more(page, 'assets');
    await expect(page.getByTestId('assets-disposed')).toBeVisible();
    await page.getByTestId('assets-disposed').locator('summary').click();
    await page.getByRole('link', { name: 'Car' }).click();
    await page.getByTestId('asset-reopen').click();
    await expect(page.getByTestId('asset-sell')).toBeVisible();
    await expect(await walletBalance(page)).toContainText('790.00');
  });

  test(`EP-042 (${language}): an expense for an asset posts nothing more and is listed on it`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await addCar(page);
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('40');
    await pickCategory(page, groceries[language]);
    await moreDetails(page);
    await page.locator('main #tx-asset').click();
    await sheet(page).getByRole('button', { name: 'Car', exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await expect(page.getByTestId('detail-asset')).toHaveText('Car');
    await axe(page);
    await page.getByTestId('detail-asset').click();
    await expect(page.getByTestId('asset-linked-row')).toHaveCount(1);
    // 1000 - 210 for the car - 40 for the expense.
    await expect(await walletBalance(page)).toContainText('750.00');
  });

  test(`EP-042 (${language}): an asset already owned can be deleted with its valuations`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await more(page, 'assets');
    await page
      .getByTestId('assets-empty')
      .getByRole('link', { name: t('asset.add') })
      .click();
    await page.getByLabel(t('asset.name')).fill('Land');
    await page.getByLabel(t('asset.kind')).selectOption('land');
    await page.getByLabel(t('asset.value')).fill('5000');
    await page.getByRole('radio', { name: t('asset.acquisition.owned') }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('asset-paid')).toContainText(t('asset.paid.none'));
    await page.getByLabel(t('asset.valuation.value')).fill('5500');
    await page.getByRole('button', { name: t('asset.valuation.add') }).click();
    await expect(page.getByTestId('asset-valuation')).toHaveCount(1);
    await page.getByTestId('asset-delete').click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('asset.delete') })
      .click();
    await expect(page.getByTestId('assets-empty')).toBeVisible();
    await expect(await walletBalance(page)).toContainText('1,000.00');
  });
}
