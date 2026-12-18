import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, moreDetails, onboard, pickCategory, tab, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-045: screenshots for the owner's look-and-feel review (R14) of S31 list and detail, S32
// detail, S18 with its merchant and product pickers, and S05's merchant: English and Arabic,
// light and dark, phone and desktop. On request only, in Chromium:
//   MERCHANT_SCREENSHOTS=1 pnpm exec playwright test merchants-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['MERCHANT_SCREENSHOTS'] !== '1', 'Screenshots on request only');

const OUT = fileURLToPath(new URL('../../../docs/design/screenshots/ep-045/', import.meta.url));
const GROCERIES = { en: 'Groceries', ar: 'البقالة' } as const;
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;
const sheet = (page: Page) => page.locator('dialog.sheet[open]');

async function shots(page: Page, name: string) {
  // "Saved" stays 3 s after a save; let it go so it does not cover the screen.
  await page.waitForTimeout(3200);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({
        path: `${OUT}web-${name}-${scheme}-${size.name}.png`,
        fullPage: true,
      });
    }
  }
  await page.setViewportSize(SIZES[0]);
  await page.emulateMedia({ colorScheme: 'light' });
}

for (const language of ['en', 'ar'] as const) {
  test(`merchant screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    const t = (key: Parameters<typeof translate>[1], params: Record<string, string> = {}) =>
      translate(language, key, params);
    await onboard(page, { language, opening: '1000' });

    for (const amount of ['70', '30']) {
      await tab(page, 'add');
      await page.getByLabel(t('tx.amount')).fill(amount);
      await pickCategory(page, GROCERIES[language]);
      await moreDetails(page);
      await page.locator('main #tx-merchant').click();
      await sheet(page).getByRole('searchbox').fill('Corner Shop');
      const add = sheet(page).getByRole('button', {
        name: t('merchant.addNamed', { name: 'Corner Shop' }),
      });
      if (await add.isVisible()) await add.click();
      else await sheet(page).getByRole('button', { name: 'Corner Shop', exact: true }).click();
      await page.getByRole('button', { name: t('common.save'), exact: true }).click();
      await expect(page.getByTestId('detail-merchant')).toBeVisible();
    }
    await shots(page, `s05-merchant-${language}`);

    await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
    await page.locator('#receipt-description-0').fill('Rice');
    await page.locator('main #receipt-product-0').click();
    await sheet(page)
      .getByRole('button', { name: t('product.addNamed', { name: 'Rice' }) })
      .click();
    await expect(page.locator('main #receipt-product-0')).toContainText('Rice');
    await page.locator('#receipt-quantity-0').fill('2');
    await page.locator('#receipt-unit-0').fill('kg');
    await page.locator('#receipt-unitPrice-0').fill('15');
    await expect(page.getByTestId('receipt-left')).toHaveText(t('receipt.done'));
    await shots(page, `s18-merchant-${language}`);
    await page.getByRole('button', { name: t('receipt.confirm') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('receipt.confirm') })
      .click();
    await expect(page.getByTestId('receipt-card-state')).toBeVisible();

    await more(page, 'merchants');
    await expect(page.getByTestId('merchant-row')).toHaveCount(1);
    await shots(page, `s31-${language}`);
    await page.getByRole('link', { name: 'Corner Shop' }).click();
    await expect(page.getByTestId('merchant-product')).toBeVisible();
    await shots(page, `s31-detail-${language}`);
    await more(page, 'products');
    await page.getByRole('link', { name: 'Rice' }).click();
    await expect(page.getByTestId('price-latest')).toBeVisible();
    await shots(page, `s32-detail-${language}`);
  });
}
