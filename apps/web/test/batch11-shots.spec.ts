import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// Batch 11 PR B: screenshots for the owner's look-and-feel review (R14) of S04 with For, S05,
// S03, S22, S08 member budgets, S14 and a credit wallet's S07: English and Arabic, light and
// dark, phone and desktop. On request only, in Chromium:
//   BATCH11_SCREENSHOTS=1 pnpm exec playwright test batch11-shots --project=chromium

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.skip(process.env['BATCH11_SCREENSHOTS'] !== '1', 'Screenshots on request only');

type Key = Parameters<typeof translate>[1];
const OUT = fileURLToPath(new URL('../../../docs/batch-11/screenshots/', import.meta.url));
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;

async function shots(page: Page, name: string) {
  // The "Saved" message of the last save is not part of the screen under review.
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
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
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);
  const omar = language === 'en' ? 'Omar' : 'عمر';
  const sara = language === 'en' ? 'Sara' : 'سارة';
  const groceries = language === 'en' ? 'Groceries' : 'البقالة';

  async function person(page: Page, name: string, self: boolean) {
    await more(page, 'people');
    await page.getByRole('link', { name: t('people.add') }).click();
    await page.getByLabel(t('people.name'), { exact: true }).fill(name);
    if (self) await page.getByTestId('person-self').check();
    else await page.getByLabel(t('people.group')).selectOption('family');
    await page.getByRole('button', { name: t('people.save') }).click();
    await expect(page.locator('[data-screen-id="S14"] h1')).toContainText(name);
  }

  test(`Batch 11 screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    await onboard(page, { language, opening: '5000' });
    await person(page, omar, true);
    await person(page, sara, false);

    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('100');
    await pickCategory(page, groceries);
    await moreDetails(page);
    await page.getByLabel(t('for.label')).selectOption({ label: t('for.split') });
    await page
      .getByLabel(t('for.person', { n: '1' }), { exact: true })
      .selectOption({ label: t('family.me', { name: omar }) });
    await page.getByLabel(t('for.share.percent', { n: '1', currency: 'SAR' })).fill('60');
    await page
      .getByLabel(t('for.person', { n: '2' }), { exact: true })
      .selectOption({ label: sara });
    await page.getByLabel(t('for.share.percent', { n: '2', currency: 'SAR' })).fill('40');
    await shots(page, `web-s04-for-${language}`);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('for-facts')).toBeVisible();
    await shots(page, `web-s05-for-${language}`);

    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('50');
    await pickCategory(page, groceries);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

    await tab(page, 'transactions');
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await shots(page, `web-s03-for-${language}`);

    await tab(page, 'budget');
    // EP-118: S08's budgets load above this link and push it down 224 px. Wait for S08 itself
    // (the tab click returns while the last screen is still shown), then until nothing on it is
    // loading, or the click can land on the section instead of the link.
    await expect(page.locator('[data-screen-id="S08"]')).toBeVisible();
    await expect(page.locator('main [role="status"]')).toHaveCount(0);
    await page.getByRole('link', { name: t('member.add') }).click();
    await page.locator('#member-person').selectOption({ label: sara });
    await page.locator('#member-name').fill(sara);
    await page.locator('#member-amount').fill('100');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('member-budget-card')).toBeVisible();
    await shots(page, `web-s08-member-${language}`);

    await more(page, 'family');
    await expect(page.getByTestId('family-total')).toBeVisible();
    await page.getByRole('button', { name: t('family.details', { name: omar }) }).click();
    await expect(page.getByTestId('family-details')).toBeVisible();
    await shots(page, `web-s22-${language}`);

    await more(page, 'people');
    await page.getByRole('link', { name: sara }).click();
    await expect(page.getByTestId('person-spent-amount')).toBeVisible();
    await shots(page, `web-s14-person-${language}`);

    await tab(page, 'wallets');
    await page.locator('a[href="/wallets/new/"]').first().click();
    await page.locator('#wallet-name').fill('Visa');
    await page.locator('#wallet-type').selectOption('credit');
    await page.getByRole('button', { name: t('onboarding.wallet.create') }).click();
    await page.getByRole('button', { name: t('wallet.edit') }).click();
    await page.locator('#wallet-creditLimit').fill('5000');
    await page.locator('#wallet-statementDay').fill('25');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('credit-limit')).toBeVisible();
    await page.getByRole('button', { name: t('card.add') }).click();
    await page.locator('#card-nickname').fill(language === 'en' ? 'Travel' : 'السفر');
    await page.locator('#card-last4').fill('4242');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('card-row')).toBeVisible();
    await shots(page, `web-s07-credit-${language}`);
  });
}
