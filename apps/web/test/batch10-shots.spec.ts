import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, onboard, test } from './fixtures.ts';
import { more } from './routes.ts';

// Batch 10 PR B: screenshots for the owner's look-and-feel review (R14) of the Return form, S15
// with a Return and a forgiveness, and a charge on money lent: English and Arabic, light and dark,
// phone and desktop. On request only, in Chromium:
//   BATCH10_SCREENSHOTS=1 pnpm exec playwright test batch10-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['BATCH10_SCREENSHOTS'] !== '1', 'Screenshots on request only');

type Key = Parameters<typeof translate>[1];
const OUT = fileURLToPath(new URL('../../../docs/batch-10/screenshots/', import.meta.url));
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;

async function shots(page: Page, name: string) {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: `${OUT}${name}-${scheme}-${size.name}.png`, fullPage: true });
    }
  }
  await page.setViewportSize(SIZES[0]);
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key) => translate(language, key);

  test(`Batch 10 screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await onboard(page, { language, opening: '5000' });
    await more(page, 'debts');
    await page.getByRole('link', { name: t('inst.buy') }).click();
    await page.getByLabel(t('inst.whatBought')).fill(language === 'en' ? 'Phone' : 'هاتف');
    await page.getByLabel(t('inst.price')).fill('1200');
    await page.getByLabel(t('inst.category')).selectOption({ index: 1 });
    await page.locator('#inst-provider').fill('Tabby');
    await page.getByLabel(t('inst.downPayment')).fill('200');
    await page.getByLabel(t('inst.count')).fill('4');
    const d = new Date();
    await page
      .getByLabel(t('inst.firstDue'))
      .fill(new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10));
    await page.getByRole('button', { name: t('inst.save') }).click();
    await expect(page.getByTestId('financing-owed')).toBeVisible();

    await page.getByTestId('financing').getByRole('link').first().click();
    await page.getByRole('link', { name: t('return.action') }).click();
    await page.getByLabel(t('return.wallet')).selectOption({ index: 1 });
    await page.locator('#return-wallet-amount').fill('100');
    await page.getByLabel(t('return.debtAmount')).fill('300');
    await page.getByRole('button', { name: t('return.review') }).click();
    await expect(page.getByTestId('return-review')).toBeVisible();
    await shots(page, `web-return-${language}`);
    await page.getByRole('button', { name: t('return.confirm') }).click();
    await expect(page.getByTestId('refund-off-debt')).toBeVisible();
    await shots(page, `web-s05-return-${language}`);

    await page.getByRole('link', { name: t('inst.openDebt') }).click();
    await page.getByRole('button', { name: t('forgive.action') }).click();
    await page.getByLabel(t('forgive.amount')).fill('50');
    await page.getByLabel(t('forgive.reason')).fill(language === 'en' ? 'Goodwill' : 'حسن نية');
    await page.getByRole('button', { name: t('forgive.save'), exact: true }).click();
    await expect(page.getByTestId('forgiveness-row')).toBeVisible();
    await shots(page, `web-s15-financed-${language}`);

    await more(page, 'debts');
    await page.getByRole('link', { name: t('debt.add') }).click();
    await page.getByLabel(t('debt.counterpartyName')).fill(language === 'en' ? 'Omar' : 'عمر');
    await page.getByLabel(t('debt.amount')).fill('300');
    await page.getByRole('button', { name: t('debt.save') }).click();
    await page.getByRole('button', { name: t('lent.add') }).click();
    await page.getByLabel(t('lent.amount')).fill('50');
    await page.getByRole('button', { name: t('lent.save') }).click();
    await expect(page.getByTestId('lent-charge-row')).toBeVisible();
    await shots(page, `web-s15-lent-${language}`);
    await page.getByRole('link', { name: t('debt.pay') }).click();
    await page.getByLabel(t('payment.amount')).fill('100');
    await page.getByLabel(t('payment.chargeCategory')).selectOption({ index: 1 });
    await expect(page.getByTestId('payment-preview')).toBeVisible();
    await shots(page, `web-payment-charges-${language}`);
  });
}
