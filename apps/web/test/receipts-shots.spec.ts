import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, onboard, pickCategory, pickWallet, tab, test } from './fixtures.ts';

// EP-017 PR B: screenshots for the owner's look-and-feel review (R14) of S04 "Pay from several
// wallets", S05's purchase section, S18 and its review, and S03's marks: English and Arabic,
// light and dark, phone and desktop. On request only, in Chromium:
//   RECEIPT_SCREENSHOTS=1 pnpm exec playwright test receipts-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['RECEIPT_SCREENSHOTS'] !== '1', 'Screenshots on request only');

const OUT = fileURLToPath(new URL('../../../docs/ep-017/', import.meta.url));
const NAMES = {
  en: { cash: 'Cash', groceries: 'Groceries', shopping: 'Shopping' },
  ar: { cash: 'نقد', groceries: 'البقالة', shopping: 'التسوق' },
} as const;
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;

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
  test(`receipt screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(120_000);
    mkdirSync(OUT, { recursive: true });
    const n = NAMES[language];
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key, {});
    await onboard(page, { language, opening: '1000' });
    await tab(page, 'wallets');
    await page.locator('a[href="/wallets/new/"]').first().click();
    await page.locator('#wallet-name').fill('Bank');
    await page.locator('#wallet-type').selectOption('bank');
    await page.locator('#wallet-opening').fill('2000');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByTestId('balance')).toBeVisible();

    await tab(page, 'add');
    await page.getByTestId('purchase-toggle').click();
    await pickWallet(page, n.cash, 'purchase-wallet-0');
    await page.locator('#purchase-amount-0').fill('60');
    await pickWallet(page, 'Bank', 'purchase-wallet-1');
    await page.locator('#purchase-amount-1').fill('40');
    await pickCategory(page, n.groceries);
    await shots(page, `s04-purchase-${language}`);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('purchase-section')).toBeVisible();
    await shots(page, `s05-purchase-${language}`);

    await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S18"]')).toBeVisible();
    await page.locator('#receipt-merchant').fill('Market');
    await page.locator('#receipt-description-0').fill(language === 'en' ? 'Milk' : 'حليب');
    await page.locator('#receipt-unitPrice-0').fill('70');
    await page.getByRole('button', { name: t('receipt.add.item') }).click();
    await page.locator('#receipt-description-1').fill(language === 'en' ? 'Soap' : 'صابون');
    await page.locator('#receipt-unitPrice-1').fill('30');
    await pickCategory(page, n.shopping, 'receipt-category-1');
    await expect(page.getByTestId('receipt-left')).toHaveText(t('receipt.done'));
    await shots(page, `s18-${language}`);
    await page.getByRole('button', { name: t('receipt.confirm') }).click();
    await expect(page.getByTestId('receipt-review')).toBeVisible();
    await shots(page, `s18-review-${language}`);
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('receipt.confirm') })
      .click();
    await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.confirmed'));
    await shots(page, `s05-receipt-${language}`);

    await tab(page, 'transactions');
    await expect(page.getByTestId('history-row').first()).toBeVisible();
    await shots(page, `s03-${language}`);
  });
}
