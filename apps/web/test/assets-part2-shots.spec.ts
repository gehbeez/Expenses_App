import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, onboard, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-042 part 2: screenshots for the owner's look-and-feel review (R14) of S33's cost and
// depreciation, the part sale form, part sales, co-owners and damage: English and Arabic, light
// and dark, phone and desktop; and a 200% text check at 320 px. On request only, in Chromium:
//   ASSET_SCREENSHOTS=1 pnpm exec playwright test assets-part2-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['ASSET_SCREENSHOTS'] !== '1', 'Screenshots on request only');

const OUT = fileURLToPath(
  new URL('../../../docs/design/screenshots/ep-042-part2/', import.meta.url),
);
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;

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
  test(`asset part 2 screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    const t = (key: Parameters<typeof translate>[1], params: Record<string, string> = {}) =>
      translate(language, key, params);
    await onboard(page, { language, opening: '1000' });
    await more(page, 'people');
    await page.getByRole('link', { name: t('people.add') }).click();
    await page.getByLabel(t('people.name'), { exact: true }).fill('Sara');
    await page.getByRole('button', { name: t('people.save') }).click();
    await expect(page.getByRole('heading', { name: 'Sara' })).toBeVisible();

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
    await page.getByLabel(t('asset.totalCost.input')).fill('800');
    await page.getByLabel(t('asset.depreciation.on')).check();
    await page.getByLabel(t('asset.depreciation.life')).fill('10');
    await page.getByLabel(t('asset.depreciation.residual')).fill('100');
    await shots(page, `s33-form-${language}`);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('asset-cost')).toBeVisible();

    await page.getByLabel(t('asset.ownership.percent')).fill('60');
    await page.getByRole('button', { name: t('asset.ownership.add') }).click();
    await expect(page.getByTestId('asset-ownership-row')).toHaveCount(1);
    await page.getByLabel(t('asset.coOwner.person')).selectOption({ label: 'Sara' });
    await page.getByLabel(t('asset.coOwner.percent')).fill('40');
    await page.getByRole('button', { name: t('asset.coOwner.add') }).click();
    await expect(page.getByTestId('asset-co-owner')).toHaveCount(1);
    await page.getByTestId('asset-damage-add').click();
    await page.getByLabel(t('asset.damage.description')).fill('Flood');
    await page.getByRole('button', { name: t('asset.damage.save') }).click();
    await expect(page.getByTestId('asset-damage-row')).toHaveCount(1);

    await page.getByTestId('asset-sell').click();
    await page.getByRole('radio', { name: t('asset.sell.part') }).click();
    await page.getByLabel(t('asset.sell.percent')).fill('15');
    await page.getByLabel(t('asset.sell.wallet')).selectOption({ index: 1 });
    await page.getByLabel(t('asset.sell.gross')).fill('200');
    await page.getByLabel(t('asset.sell.costs')).fill('20');
    await expect(page.getByTestId('asset-sale-net')).toBeVisible();
    await shots(page, `s33-sell-part-${language}`);
    await page.getByRole('button', { name: t('asset.sell.confirmPart') }).click();
    await expect(page.getByTestId('asset-part-sale')).toHaveCount(1);
    await shots(page, `s33-detail-${language}`);

    // 200% text at 320 px: nothing scrolls sideways.
    await page.setViewportSize({ width: 320, height: 800 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `${OUT}web-s33-detail-${language}-200pct-320.png`,
      fullPage: true,
    });
  });
}
