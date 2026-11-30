import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, onboard, pickCategory, tab, test } from './fixtures.ts';

// EP-048 PR B: screenshots for the owner's look-and-feel review (R14) of the split on S04, S05
// and S03: English and Arabic, light and dark, phone and desktop. On request only, in Chromium:
//   SPLIT_SCREENSHOTS=1 pnpm exec playwright test split-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['SPLIT_SCREENSHOTS'] !== '1', 'Screenshots on request only');

const OUT = fileURLToPath(new URL('../../../docs/ep-048/', import.meta.url));
const NAMES = {
  en: ['Groceries', 'Housing & rent'],
  ar: ['البقالة', 'السكن والإيجار'],
} as const;
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;

for (const language of ['en', 'ar'] as const) {
  test(`split screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    mkdirSync(OUT, { recursive: true });
    const [first, second] = NAMES[language];
    await onboard(page, { language, opening: '500' });
    await tab(page, 'add');
    await page.locator('#tx-amount').fill('42');
    await page.getByTestId('split-toggle').click();
    await pickCategory(page, first, 'tx-split-category-0');
    await page.locator('#tx-split-amount-0').fill('30');
    await pickCategory(page, second, 'tx-split-category-1');
    await page.locator('#tx-split-amount-1').fill('12');
    await page.locator('#tx-split-note-1').fill(language === 'en' ? 'batteries' : 'بطاريات');
    for (const size of SIZES) {
      await page.setViewportSize(size);
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.getByTestId('split-lines').scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `${OUT}web-s04-split-${language}-${scheme}-${size.name}.png`,
          fullPage: true,
        });
      }
    }
    await page.setViewportSize(SIZES[0]);
    await page.locator('form .form-bar button[type="submit"]').click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    for (const size of SIZES) {
      await page.setViewportSize(size);
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.screenshot({
          path: `${OUT}web-s05-split-${language}-${scheme}-${size.name}.png`,
        });
      }
    }
    await tab(page, 'transactions');
    await expect(page.getByTestId('history-row')).toHaveCount(1);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.screenshot({
          path: `${OUT}web-s03-split-${language}-${scheme}-${size.name}.png`,
        });
      }
    }
  });
}
