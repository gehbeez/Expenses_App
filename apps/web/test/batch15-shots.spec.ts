import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// Batches 14 and 15 (D13): one web screenshot set of the new and changed screens for the
// owner's hands-on review: S27 Net worth, S24 Investment overview, a financed asset on S33, S25
// Events overview, S26 Price overview, S04 with the compact amount field (G2), S05 fact lines
// (G1) and S16 with the settings that now sync (EP-103). English and Arabic, light and dark,
// phone and desktop, and a 200% text check at 320 px on each. On request only, in Chromium:
//   BATCH15_SCREENSHOTS=1 pnpm exec playwright test batch15-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['BATCH15_SCREENSHOTS'] !== '1', 'Screenshots on request only');

type Key = Parameters<typeof translate>[1];

const OUT = fileURLToPath(new URL('../../../docs/design/screenshots/batch-15/', import.meta.url));
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;
const sheet = (page: Page) => page.locator('dialog.sheet[open]');
const groceries = { en: 'Groceries', ar: 'البقالة' } as const;

async function shots(page: Page, name: string, language: Language) {
  // "Saved" stays 3 s after a save; let it go so it does not cover the screen.
  await page.waitForTimeout(3200);
  await expect(page.locator('main [role="status"]')).toHaveCount(0);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({
        path: `${OUT}web-${name}-${language}-${scheme}-${size.name}.png`,
        fullPage: true,
      });
    }
  }
  await page.setViewportSize({ width: 320, height: 800 });
  const style = await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, `${name} scrolls sideways at 200% text`).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${OUT}web-${name}-${language}-200pct-320.png`, fullPage: true });
  await style.evaluate((node) => (node as Element).remove());
  await page.setViewportSize(SIZES[0]);
  await page.emulateMedia({ colorScheme: 'light' });
}

function nextMonth(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10);
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  /** S04: an expense, linked to an event or at a merchant; ends on its S05. */
  async function expense(page: Page, amount: string, link: { event?: string; merchant?: string }) {
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill(amount);
    await pickCategory(page, groceries[language]);
    await moreDetails(page);
    if (link.event) {
      await page.locator('main #tx-event').click();
      await sheet(page).getByRole('button', { name: link.event }).click();
      await expect(sheet(page)).toHaveCount(0);
    }
    if (link.merchant) {
      await page.locator('main #tx-merchant').click();
      await sheet(page).getByRole('searchbox').fill(link.merchant);
      const add = sheet(page).getByRole('button', {
        name: t('merchant.addNamed', { name: link.merchant }),
      });
      if (await add.isVisible()) await add.click();
      else await sheet(page).getByRole('button', { name: link.merchant, exact: true }).click();
      await expect(sheet(page)).toHaveCount(0);
    }
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  }

  /** S18 from S05: one item of Rice, `quantity` kg at `price` a kg, confirmed. */
  async function riceReceipt(page: Page, quantity: string, price: string, first: boolean) {
    await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S18"]')).toBeVisible();
    await page.locator('#receipt-description-0').fill('Rice');
    await page.locator('main #receipt-product-0').click();
    await sheet(page)
      .getByRole('button', {
        name: first ? t('product.addNamed', { name: 'Rice' }) : 'Rice',
        exact: true,
      })
      .click();
    await expect(page.locator('main #receipt-product-0')).toContainText('Rice');
    await page.locator('#receipt-quantity-0').fill(quantity);
    await page.locator('#receipt-unit-0').fill('kg');
    await page.locator('#receipt-unitPrice-0').fill(price);
    await expect(page.getByTestId('receipt-left')).toHaveText(t('receipt.done'));
    await page.getByRole('button', { name: t('receipt.confirm') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('receipt.confirm') })
      .click();
    await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.confirmed'));
  }

  test(`Batch 14 and 15 screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(600_000);
    mkdirSync(OUT, { recursive: true });
    await onboard(page, { language, opening: '5000' });

    // A car for 1,200: 200 down, 1,000 over 4 months to Tabby, a 60 charge added to what is owed.
    await more(page, 'debts');
    await page.getByRole('link', { name: t('inst.buy') }).click();
    await page.getByLabel(t('inst.asAsset')).check();
    await page.getByLabel(t('inst.assetName')).fill('Car');
    await page.getByLabel(t('asset.kind')).selectOption('vehicle');
    await page.getByLabel(t('asset.ownership.yours')).fill('100');
    await page.getByLabel(t('inst.price')).fill('1200');
    await page.locator('#inst-provider').fill('Tabby');
    await page.getByLabel(t('inst.downPayment')).fill('200');
    await page.getByRole('button', { name: t('inst.addCharge') }).click();
    await page.getByLabel(t('inst.chargeAmount')).fill('60');
    await page.getByLabel(t('inst.count')).fill('4');
    await page.getByLabel(t('inst.firstDue')).fill(nextMonth());
    await page.getByRole('button', { name: t('inst.save') }).click();
    await expect(page.getByTestId('financing-owed')).toContainText('1,060.00');
    await page.getByTestId('debt-source-asset').click();
    await expect(page.getByTestId('asset-financed-price')).toContainText('1,200.00');
    await shots(page, 's33-financed', language);

    // Gold: 10 g bought for 2,500, priced at 300 a gram, so S24 has a figure to show.
    await more(page, 'investments');
    await page
      .getByRole('link', { name: t('inv.buyGold') })
      .first()
      .click();
    await page.locator('#trade-name').fill('Bars');
    await page.locator('#trade-weight').fill('10');
    await page.locator('#trade-price').fill('2500');
    await page.getByRole('button', { name: t('inv.save.buy') }).click();
    await expect(page.getByTestId('holding-detail')).toBeVisible();
    await page
      .getByRole('button', { name: t('inv.addPrice'), exact: true })
      .first()
      .click();
    await page.locator('#price-amount').fill('300');
    await page
      .getByTestId('price-form')
      .getByRole('button', { name: t('inv.addPrice') })
      .click();
    await expect(page.getByTestId('price-form')).toHaveCount(0);

    // An event with two expenses, and Rice at two merchants.
    await more(page, 'events');
    await page.locator('main a[href="/event/edit/"]').first().click();
    await page.getByLabel(t('event.name')).fill('Trip');
    await page.getByLabel(t('event.startDate')).fill('2000-01-01');
    await page.getByLabel(t('event.budget'), { exact: true }).fill('100');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Trip', level: 1 })).toBeVisible();
    await expense(page, '60', { event: 'Trip' });
    await expense(page, '15', { event: 'Trip' });
    await expense(page, '70', { merchant: 'Corner Shop' });
    await riceReceipt(page, '2', '35', true);
    await expense(page, '60', { merchant: 'Big Store' });
    await riceReceipt(page, '2', '30', false);
    // S05 of that expense: the shared fact lines (G1).
    await shots(page, 's05-facts', language);

    await more(page, 'net-worth');
    await expect(page.getByTestId('nw-net-worth')).toBeVisible();
    await shots(page, 's27-net-worth', language);
    await more(page, 'investment-overview');
    await expect(page.locator('[data-screen-id="S24"]')).toBeVisible();
    await shots(page, 's24-investments', language);
    await more(page, 'event-overview');
    await expect(page.getByTestId('ev-dash-event')).toHaveCount(1);
    await shots(page, 's25-events', language);
    await more(page, 'price-overview');
    await expect(page.getByTestId('price-dash-row')).toHaveCount(1);
    await shots(page, 's26-prices', language);

    // S04 with an amount typed: the compact amount field with its currency (G2).
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('1234.5');
    await shots(page, 's04-amount', language);

    // S16: start of week, budget warning, balance-excluded entries and Hijri dates now sync.
    await more(page, 'settings');
    await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
    await shots(page, 's16-settings', language);
  });
}
