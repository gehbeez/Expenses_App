import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-059: screenshots of S23 for the owner's look-and-feel review (R14): English and Arabic,
// light and dark, phone and desktop; and a 200% text check at 320 px. On request only, in
// Chromium:
//   ASSET_SCREENSHOTS=1 pnpm exec playwright test asset-dashboard-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['ASSET_SCREENSHOTS'] !== '1', 'Screenshots on request only');

const OUT = fileURLToPath(new URL('../../../docs/design/screenshots/ep-059/', import.meta.url));
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;
const sheet = (page: Page) => page.locator('dialog.sheet[open]');
const groceries = { en: 'Groceries', ar: 'البقالة' } as const;

async function shots(page: Page, name: string) {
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
  test(`S23 screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await onboard(page, { language, opening: '1000' });

    // Land bought for 400, worth 800; 15% sold for 200 less 20.
    await more(page, 'assets');
    await page
      .getByTestId('assets-empty')
      .getByRole('link', { name: t('asset.add') })
      .click();
    await page.getByLabel(t('asset.name')).fill('Land');
    await page.getByLabel(t('asset.kind')).selectOption('land');
    await page.getByLabel(t('asset.value')).fill('800');
    await page.getByLabel(t('asset.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.paid.input')).fill('400');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('asset-sell')).toBeVisible();
    await page.getByTestId('asset-sell').click();
    await page.getByRole('radio', { name: t('asset.sell.part') }).click();
    await page.getByLabel(t('asset.sell.percent')).fill('15');
    await page.getByLabel(t('asset.sell.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.sell.gross')).fill('200');
    await page.getByLabel(t('asset.sell.costs')).fill('20');
    await page.getByRole('button', { name: t('asset.sell.confirmPart') }).click();
    await expect(page.getByTestId('asset-part-sale')).toHaveCount(1);

    // A car received, cost unknown: "Cost basis unavailable".
    await more(page, 'assets');
    await page
      .getByRole('link', { name: t('asset.add') })
      .first()
      .click();
    await page.getByLabel(t('asset.name')).fill('Car');
    await page.getByLabel(t('asset.kind')).selectOption('vehicle');
    await page.getByLabel(t('asset.value')).fill('300');
    await page.getByRole('radio', { name: t('asset.acquisition.owned') }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('asset-sell')).toBeVisible();

    // A 40 cost linked to Land.
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('40');
    await pickCategory(page, groceries[language]);
    await moreDetails(page);
    await page.locator('main #tx-asset').click();
    await sheet(page).getByRole('button', { name: 'Land', exact: true }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

    await more(page, 'asset-overview');
    await expect(page.getByTestId('asset-dash-share')).toBeVisible();
    await expect(page.getByTestId('asset-dash-unknown-cost')).toBeVisible();
    // "Saved" stays 3 s after a save; let it go so it does not cover the screen.
    await page.waitForTimeout(3200);
    await shots(page, `s23-${language}`);

    // 200% text at 320 px: nothing scrolls sideways.
    await page.setViewportSize({ width: 320, height: 800 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${OUT}web-s23-${language}-200pct-320.png`, fullPage: true });
  });
}
