import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, onboard, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-043 PR D: screenshots of S34, a holding, the sell form and S07's Investment section for the
// owner's look-and-feel review (R14): English and Arabic, light and dark, phone and desktop; and
// a 200% text check at 320 px on each. On request only, in Chromium:
//   INVESTMENT_SCREENSHOTS=1 pnpm exec playwright test investments-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['INVESTMENT_SCREENSHOTS'] !== '1', 'Screenshots on request only');

const OUT = fileURLToPath(new URL('../../../docs/design/screenshots/ep-043/', import.meta.url));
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
  await page.setViewportSize({ width: 320, height: 800 });
  const style = await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, `${name} scrolls sideways at 200% text`).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${OUT}web-${name}-200pct-320.png`, fullPage: true });
  await style.evaluate((node) => (node as Element).remove());
  await page.setViewportSize(SIZES[0]);
  await page.emulateMedia({ colorScheme: 'light' });
}

for (const language of ['en', 'ar'] as const) {
  test(`S34 screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(300_000);
    mkdirSync(OUT, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await onboard(page, { language, opening: '20000' });

    // Bars: 10 g bought for 2,500 and 5 g for 1,400, priced at 300 a gram, 6 g sold for 1,800.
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
    await page.getByRole('link', { name: t('inv.buyMore') }).click();
    await page.locator('#trade-weight').fill('5');
    await page.locator('#trade-price').fill('1300');
    await page.locator('#trade-making').fill('100');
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
    await expect(page.getByTestId('price-row')).toHaveCount(1);
    await page.getByTestId('holding-sell').click();
    await page.locator('#trade-weight').fill('6');
    await page.locator('#trade-gross').fill('1800');
    await expect(page.getByTestId('preview-realized')).toBeVisible();
    await shots(page, `sell-${language}`);
    await page.getByRole('button', { name: t('inv.save.sell') }).click();
    await expect(page.getByTestId('holding-realized')).toBeVisible();
    await shots(page, `holding-${language}`);

    // Rings: 21 karat jewellery, no price yet: "Valuation unavailable".
    await more(page, 'investments');
    await page
      .getByRole('link', { name: t('inv.buyGold') })
      .first()
      .click();
    await page.locator('#trade-name').fill('Rings');
    await page.getByRole('radio', { name: t('inv.form.jewellery') }).click();
    await page.locator('#trade-purity').fill('21');
    await page.locator('#trade-weight').fill('8');
    await page.locator('#trade-price').fill('1900');
    await page.getByRole('button', { name: t('inv.save.buy') }).click();
    await expect(page.getByTestId('holding-detail')).toBeVisible();

    // A USD broker wallet tracked with an opening cost of 3,750, valued at 3.8.
    await tab(page, 'wallets');
    await page.locator('a[href="/wallets/new/"]').click();
    await page.locator('#wallet-name').fill('Broker');
    await page.locator('#wallet-type').selectOption('bank');
    await page.locator('#wallet-currency').selectOption('USD');
    await page.locator('#wallet-opening').fill('1000');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByTestId('balance')).toBeVisible();
    await page.getByTestId('investment-start').click();
    await page.locator('#investment-opening').fill('3750');
    await shots(page, `track-${language}`);
    await page.getByRole('button', { name: t('inv.track.confirm') }).click();
    await expect(page.getByTestId('investment-section')).toHaveAttribute('data-tracking', 'true');
    await shots(page, `s07-${language}`);

    await more(page, 'investments');
    await expect(page.getByTestId('gold-total-incomplete')).toBeVisible();
    await shots(page, `s34-${language}`);
  });
}
