import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-059: S23 Assets dashboard. Your ownership value first, the full value beside it; cost,
// unrealized gain, realized gain on a part sale and linked costs each on their own, never added;
// the costs figure opens an S03 list filtered by asset whose day total equals it. Offline, both
// languages.

type Key = Parameters<typeof translate>[1];

const sheet = (page: Page) => page.locator('dialog.sheet[open]');
const groceries = { en: 'Groceries', ar: 'البقالة' } as const;

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

/**
 * Land bought for 400 from the only wallet, worth 800; 15% of it sold for 200 less 20 (cost 60,
 * gain 120); a 40 expense linked to it.
 */
async function seed(page: Page, language: Language) {
  const t = (key: Key) => translate(language, key);
  await onboard(page, { language, opening: '1000' });
  await goOffline(page);
  await more(page, 'assets');
  await page
    .getByTestId('assets-empty')
    .getByRole('link', { name: t('asset.add') })
    .click();
  await page.getByLabel(t('asset.name')).fill('Land');
  await page.getByLabel(t('asset.value')).fill('800');
  await page.getByLabel(t('asset.wallet')).selectOption({ index: 1 });
  await page.getByLabel(t('asset.paid.input')).fill('400');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S33"] h1')).toHaveText('Land');
  await page.getByTestId('asset-sell').click();
  await page.getByRole('radio', { name: t('asset.sell.part') }).click();
  await page.getByLabel(t('asset.sell.percent')).fill('15');
  await page.getByLabel(t('asset.sell.wallet')).selectOption({ index: 1 });
  await page.getByLabel(t('asset.sell.gross')).fill('200');
  await page.getByLabel(t('asset.sell.costs')).fill('20');
  await page.getByRole('button', { name: t('asset.sell.confirmPart') }).click();
  await expect(page.getByTestId('asset-part-sale')).toHaveCount(1);
  await tab(page, 'add');
  await page.getByLabel(t('tx.amount')).fill('40');
  await pickCategory(page, groceries[language]);
  await moreDetails(page);
  await page.locator('main #tx-asset').click();
  await sheet(page).getByRole('button', { name: 'Land', exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key) => translate(language, key);

  test(`S23 (${language}): values, gains and costs apart, and a reconciled drill-down, offline`, async ({
    page,
  }) => {
    await seed(page, language);
    await more(page, 'assets');
    await page.getByTestId('asset-overview-link').click();
    await expect(page.getByRole('heading', { name: t('screen.S23') })).toBeVisible();
    // 85% of 800; the full value apart; cost left 400 - 60 = 340; unrealized 680 - 340.
    await expect(page.getByTestId('asset-dash-share')).toContainText('680.00');
    await expect(page.getByTestId('asset-dash-value')).toContainText('800.00');
    await expect(page.getByTestId('asset-dash-cost')).toContainText('340.00');
    await expect(page.getByTestId('asset-dash-unrealized')).toContainText('340.00');
    await expect(page.getByTestId('asset-dash-unknown-cost')).toHaveCount(0);
    // The part sale: net 180 less cost 60, shown only.
    await expect(page.getByTestId('asset-dash-realized')).toContainText('120.00');
    await expect(page.getByTestId('asset-dash-sale')).toHaveCount(1);
    // Linked costs: the 40 expense only; never the purchase or the sale cash.
    await expect(page.getByTestId('asset-dash-costs')).toContainText('40.00');
    await expect(page.getByTestId('asset-dash-income')).toContainText('0.00');
    await expect(page.getByTestId('asset-dash-net')).toContainText('40.00');
    await expect(page.getByTestId('asset-dash-kind')).toHaveCount(1);
    await expect(page.getByTestId('asset-dash-row')).toHaveCount(1);
    await expect(page.getByTestId('asset-dash-upcoming-none')).toBeVisible();
    await axe(page);

    // The costs figure opens S03 filtered by the asset; its day total equals the figure.
    await page.getByTestId('asset-dash-costs-link').click();
    await expect(page.getByTestId('history-row')).toHaveCount(1);
    await expect(page.locator('[data-testid^="chip-asset-"]')).toHaveText('Land');
    await expect(page.locator('.day-totals').first()).toContainText('40.00');
  });

  test(`S23 at 200% text on a 320 px phone: no sideways scroll (${language})`, async ({ page }) => {
    await seed(page, language);
    await more(page, 'asset-overview');
    await expect(page.getByTestId('asset-dash-row')).toHaveCount(1);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${String(width)} px`).toBeLessThanOrEqual(0);
    }
  });
}

test('S23: an empty state with one action', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await more(page, 'asset-overview');
  await expect(page.getByTestId('asset-dash-empty')).toBeVisible();
  await expect(page.getByTestId('asset-dash-empty').getByRole('link')).toHaveCount(1);
});

test('S23: a period before the asset was bought shows nothing held and no sale', async ({
  page,
}) => {
  const t = (key: Key) => translate('en', key);
  await seed(page, 'en');
  await more(page, 'asset-overview');
  await page.locator('#asset-dash-range').selectOption('custom');
  await page.getByLabel(t('filter.from')).fill('2020-01-01');
  await page.getByLabel(t('filter.to')).fill('2020-01-31');
  await page.getByRole('button', { name: t('debtDash.apply') }).click();
  await expect(page.getByTestId('asset-dash-share')).toContainText('0.00');
  await expect(page.getByText(t('assetDash.assets.none'))).toBeVisible();
  await expect(page.getByTestId('asset-dash-sales-none')).toBeVisible();
});
