import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, moreDetails, onboard, pickCategory, tab, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-042: screenshots for the owner's look-and-feel review (R14) of the S33 list, detail and
// form, and S05's asset: English and Arabic, light and dark, phone and desktop. On request only,
// in Chromium:
//   ASSET_SCREENSHOTS=1 pnpm exec playwright test assets-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['ASSET_SCREENSHOTS'] !== '1', 'Screenshots on request only');

const OUT = fileURLToPath(new URL('../../../docs/design/screenshots/ep-042/', import.meta.url));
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
  test(`asset screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    const t = (key: Parameters<typeof translate>[1], params: Record<string, string> = {}) =>
      translate(language, key, params);
    await onboard(page, { language, opening: '1000' });

    await more(page, 'assets');
    await page
      .getByTestId('assets-empty')
      .getByRole('link', { name: t('asset.add') })
      .click();
    await page.getByLabel(t('asset.name')).fill('Car');
    await page.getByLabel(t('asset.kind')).selectOption('vehicle');
    await page.getByLabel(t('asset.value')).fill('200');
    await page.getByLabel(t('asset.ownership.yours')).fill('50');
    await page.getByLabel(t('asset.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.paid.input')).fill('210');
    await shots(page, `s33-form-${language}`);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('asset-paid')).toBeVisible();
    await page.getByLabel(t('asset.valuation.value')).fill('180');
    await page.getByRole('button', { name: t('asset.valuation.add') }).click();
    await expect(page.getByTestId('asset-valuation')).toHaveCount(1);

    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('40');
    await pickCategory(page, GROCERIES[language]);
    await moreDetails(page);
    await page.locator('main #tx-asset').click();
    await sheet(page).getByRole('button', { name: 'Car', exact: true }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('detail-asset')).toBeVisible();
    await shots(page, `s05-asset-${language}`);

    await page.getByTestId('detail-asset').click();
    await expect(page.getByTestId('asset-linked-row')).toHaveCount(1);
    await shots(page, `s33-detail-${language}`);
    await page.getByTestId('asset-sell').click();
    await page.getByLabel(t('asset.sell.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.sell.gross')).fill('230');
    await shots(page, `s33-sell-${language}`);
    await page.getByRole('button', { name: t('asset.sell.confirmSold') }).click();
    await expect(page.getByTestId('asset-gain')).toBeVisible();
    await shots(page, `s33-sold-${language}`);

    await more(page, 'assets');
    await page.getByTestId('assets-disposed').locator('summary').click();
    await shots(page, `s33-list-${language}`);
  });
}
