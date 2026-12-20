import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-042 part 2 (ADR-029): S33 cost, depreciation, named co-owners, part sales with selling
// costs, undo, damage records and the income and costs card. Offline, in both languages. A
// sale moves the wallet by the net only; gains, values and co-owners post nothing.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

for (const language of ['en', 'ar'] as const satisfies readonly Language[]) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  async function addPerson(page: Page, name: string) {
    await more(page, 'people');
    await page.getByRole('link', { name: t('people.add') }).click();
    await page.getByLabel(t('people.name'), { exact: true }).fill(name);
    await page.getByRole('button', { name: t('people.save') }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }

  async function newAsset(page: Page) {
    await more(page, 'assets');
    await page
      .getByTestId('assets-empty')
      .getByRole('link', { name: t('asset.add') })
      .click();
  }

  const openAsset = async (page: Page, name: string) => {
    await more(page, 'assets');
    await page.getByRole('link', { name }).click();
    await expect(page.locator('[data-screen-id="S33"] h1')).toHaveText(name);
  };

  const wallet = async (page: Page) => {
    await tab(page, 'wallets');
    return page.locator('.wallet-row').first();
  };

  /** Land bought for 400 from the only wallet, the whole worth 800. */
  async function addLand(page: Page, { depreciate = false } = {}) {
    await newAsset(page);
    await page.getByLabel(t('asset.name')).fill('Land');
    await page.getByLabel(t('asset.value')).fill('800');
    await page.getByLabel(t('asset.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.paid.input')).fill('400');
    await page.getByLabel(t('asset.totalCost.input')).fill('800');
    if (depreciate) {
      await page.getByLabel(t('asset.depreciation.on')).check();
      await page.getByLabel(t('asset.depreciation.life')).fill('10');
      await page.getByLabel(t('asset.depreciation.residual')).fill('0');
    }
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S33"] h1')).toHaveText('Land');
  }

  /** Your share lowered to 60% from today: posts nothing. */
  async function ownSixty(page: Page) {
    await page.getByLabel(t('asset.ownership.percent')).fill('60');
    await page.getByRole('button', { name: t('asset.ownership.add') }).click();
    await expect(page.getByTestId('asset-ownership-row')).toHaveCount(1);
  }

  test(`EP-042 part 2 (${language}): cost, depreciation and a co-owner, offline`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await addPerson(page, 'Sara');
    await goOffline(page);
    await addLand(page, { depreciate: true });
    await expect(page.getByTestId('asset-total-cost')).toContainText('800.00');
    await expect(page.getByTestId('asset-cost')).toContainText('400.00');
    await expect(page.getByTestId('asset-value')).toContainText('800.00');
    await expect(page.getByTestId('asset-depreciated')).toContainText('800.00');
    await expect(page.getByTestId('asset-unrealized')).toContainText('400.00');
    await axe(page);

    // A co-owner's share that passes 100% is refused; lowering yours to 60% first lets 40% in.
    await page.getByLabel(t('asset.coOwner.person')).selectOption({ label: 'Sara' });
    await page.getByLabel(t('asset.coOwner.percent')).fill('40');
    await page.getByRole('button', { name: t('asset.coOwner.add') }).click();
    await expect(page.getByTestId('asset-co-owners').getByRole('alert')).toHaveText(
      t('asset.error.overAllocated'),
    );
    await ownSixty(page);
    await page.getByRole('button', { name: t('asset.coOwner.add') }).click();
    await expect(page.getByTestId('asset-co-owner')).toContainText('Sara');
    await expect(page.getByTestId('asset-co-owner')).toContainText('40');
    await expect(page.getByTestId('asset-share')).toContainText('480.00');
  });

  test(`EP-042 part 2 (${language}): a part sale with selling costs, and its undo, offline`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await addLand(page);
    await ownSixty(page);
    // Selling all you hold as a "part" is refused; 15% of the whole for 200, less 20 in costs.
    await page.getByTestId('asset-sell').click();
    await page.getByRole('radio', { name: t('asset.sell.part') }).click();
    await expect(page.getByTestId('asset-sale-held')).toContainText('60');
    await page.getByLabel(t('asset.sell.percent')).fill('60');
    await page.getByLabel(t('asset.sell.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.sell.gross')).fill('200');
    await page.getByLabel(t('asset.sell.costs')).fill('20');
    await page.getByRole('button', { name: t('asset.sell.confirmPart') }).click();
    await expect(page.getByLabel(t('asset.sell.percent'))).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel(t('asset.sell.percent')).fill('15');
    await expect(page.getByTestId('asset-sale-net')).toContainText('180.00');
    await axe(page);
    await page.getByRole('button', { name: t('asset.sell.confirmPart') }).click();
    await expect(page.getByTestId('asset-part-sale')).toHaveCount(1);
    // Cost of the part sold: 400 × 15 ÷ 60 = 100; gain 180 - 100 = 80; cost left 300.
    const sale = page.getByTestId('asset-part-sale');
    await expect(sale).toContainText('100.00');
    await expect(sale).toContainText('80.00');
    await expect(page.getByTestId('asset-remaining-cost')).toContainText('300.00');
    await expect(page.getByTestId('asset-gain')).toContainText('80.00');
    // The wallet received the net once: 1000 - 400 + 180.
    await expect(await wallet(page)).toContainText('780.00');

    // Undo takes the net back and keeps the sale in the history.
    await openAsset(page, 'Land');
    await page.getByTestId('asset-part-sale-undo').click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('asset.partSale.undo') })
      .click();
    await expect(page.getByTestId('asset-part-sale')).toContainText(t('asset.partSale.undone'));
    await expect(page.getByTestId('asset-part-sale-undo')).toHaveCount(0);
    await expect(await wallet(page)).toContainText('600.00');
  });

  test(`EP-042 part 2 (${language}): a damage record is added, edited and deleted, posting nothing`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await addLand(page);
    await page.getByTestId('asset-damage-add').click();
    await page.getByLabel(t('asset.damage.description')).fill('Flood');
    await page.getByRole('button', { name: t('asset.damage.save') }).click();
    await expect(page.getByTestId('asset-damage-row')).toContainText('Flood');
    await expect(page.getByTestId('asset-damage-row').getByTestId('photos-section')).toBeVisible();
    await page
      .getByTestId('asset-damage-row')
      .getByRole('button', { name: t('asset.damage.edit') })
      .click();
    await page.getByLabel(t('asset.damage.description')).fill('Flood damage');
    await page.getByRole('button', { name: t('asset.damage.save') }).click();
    await expect(page.getByTestId('asset-damage-row')).toContainText('Flood damage');
    await axe(page);
    await page
      .getByTestId('asset-damage-row')
      .getByRole('button', { name: t('asset.damage.delete') })
      .click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('asset.damage.delete') })
      .click();
    await expect(page.getByTestId('asset-damage-row')).toHaveCount(0);
    await expect(page.getByTestId('asset-operating')).toContainText(t('asset.operating.none'));
    await expect(await wallet(page)).toContainText('600.00');
  });

  test(`EP-042 part 2 (${language}): an asset already owned shows "Cost basis unavailable" until its cost is entered`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await newAsset(page);
    await page.getByLabel(t('asset.name')).fill('Gift');
    await page.getByLabel(t('asset.value')).fill('300');
    await page.getByRole('radio', { name: t('asset.acquisition.owned') }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('asset-cost')).toHaveText(t('asset.costUnavailable'));
    await expect(page.getByTestId('asset-unrealized')).toHaveText(t('asset.costUnavailable'));

    // A gift: cost 0, known. No money moves.
    await page.getByRole('link', { name: t('asset.editAction') }).click();
    await page.getByLabel(t('asset.historicalCost')).fill('0');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('asset-cost')).toContainText('0.00');
    await expect(page.getByTestId('asset-unrealized')).toContainText('300.00');
    // Kept after the app opens again.
    await page.reload();
    await expect(page.getByTestId('asset-cost')).toContainText('0.00');
    await expect(await wallet(page)).toContainText('1,000.00');
  });
}
