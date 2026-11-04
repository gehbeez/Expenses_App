import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { ORIGIN, expect, onboard, test, tr } from './fixtures.ts';

// EP-008 / S01: local-only onboarding with no network and no login.

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element not visible');
  return b;
}

/** Screen x of the first and last character of an element's text. */
async function textEnds(locator: Locator): Promise<{ first: number; last: number; text: string }> {
  return locator.evaluate((el) => {
    const node = el.firstChild as Text;
    const rect = (i: number) => {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      return range.getBoundingClientRect().x;
    };
    return { first: rect(0), last: rect(node.length - 1), text: node.data };
  });
}

async function toWalletStep(page: Page, language: 'en' | 'ar' = 'en') {
  await page.goto('/');
  if (language === 'ar') await page.getByRole('radio', { name: 'العربية' }).click();
  await page.getByRole('button', { name: tr(language, 'common.continue') }).click();
  await page.getByRole('button', { name: tr(language, 'common.continue') }).click();
  await page.getByRole('button', { name: tr(language, 'onboarding.continueOffline') }).click();
  await expect(
    page.getByRole('heading', { name: tr(language, 'onboarding.wallet.title') }),
  ).toBeVisible();
}

test('a first visit shows S01 in English, left to right, step 1 of 4', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByText('Step 1 of 4')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'English' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('finishes offline, sends nothing, and lands on an empty Home', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
  const sent: string[] = [];
  page.on('request', (request) => {
    // Next.js prefetches its own route files (GET/HEAD); anything else would be data leaving.
    const ownFile =
      request.url().startsWith(`${ORIGIN}/`) &&
      ['GET', 'HEAD'].includes(request.method()) &&
      request.postData() === null;
    if (!ownFile) sent.push(`${request.method()} ${request.url()}`);
  });
  await context.setOffline(true);

  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Search currencies').fill('kuwait');
  await page.getByRole('radio', { name: /Kuwaiti Dinar/ }).check();
  await page.getByLabel('Profile name (optional)').fill('Sara');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('web-storage-notice')).toContainText(
    'Your data is stored only in this browser',
  );
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await expect(page.getByTestId('persistence')).toBeVisible({ timeout: 10_000 });
  await page.getByLabel('Opening balance (optional)').fill('1250.125');
  await expect(page.getByTestId('opening-preview')).toHaveText('KWD 1,250.125');
  await page.getByRole('button', { name: 'Create wallet' }).click();

  await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
  await expect(page.getByText('Hello, Sara')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Getting started' })).toBeVisible();
  // AT-10 (local part): nothing was sent anywhere while onboarding.
  expect(sent).toEqual([]);
});

test('keeps the profile after a reload', async ({ page, browserName }) => {
  test.skip(
    browserName === 'webkit',
    'Playwright WebKit here drops storage between page loads; Safari is checked manually (ADR-010).',
  );
  await onboard(page, { name: 'Sara', opening: '10' });
  await page.reload();
  await expect(page.getByText('Hello, Sara')).toBeVisible();
  await expect(page.locator('[data-screen-id="S01"]')).toHaveCount(0);
});

test('onboards in Arabic: RTL at once, Arabic currency search, Western digits', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('الخطوة 1 من 4')).toBeVisible();
  await page.getByRole('button', { name: 'متابعة' }).click();
  await page.getByLabel('ابحث عن عملة').fill('ريال');
  await expect(page.getByRole('radio', { name: /SAR/ })).toBeChecked();
  await page.getByRole('button', { name: 'متابعة' }).click();
  await page.getByRole('button', { name: 'المتابعة دون اتصال' }).click();
  await expect(page.getByLabel('اسم المحفظة')).toHaveValue('نقد');

  await page.getByLabel('الرصيد الافتتاحي (اختياري)').fill('-87.25');
  const preview = page.getByTestId('amount');
  await expect(preview).toHaveText('-87.25 ر.س.');
  const number = preview.locator('[data-part="number"]');
  const currency = await box(preview.locator('[data-part="currency"]'));
  expect(currency.x).toBeLessThan((await box(number)).x);
  const ends = await textEnds(number);
  expect(ends.text).toBe('-87.25');
  expect(ends.first).toBeLessThan(ends.last);

  await page.getByRole('button', { name: 'إنشاء المحفظة' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('الرئيسية');
  await expect(page.getByRole('heading', { name: 'لنبدأ' })).toBeVisible();
});

test('shows English amounts with the minus before the currency', async ({ page }) => {
  await toWalletStep(page);
  await page.getByLabel('Opening balance (optional)').fill('-87.25');
  const preview = page.getByTestId('amount');
  await expect(preview).toHaveText('-SAR 87.25');
  const minus = await box(preview.locator('[data-part="number"]').first());
  const currency = await box(preview.locator('[data-part="currency"]'));
  const number = preview.locator('[data-part="number"]').nth(1);
  expect(minus.x).toBeLessThan(currency.x);
  expect(currency.x).toBeLessThan((await box(number)).x);
});

test('explains invalid input next to the field', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Search currencies').fill('zzzz');
  await expect(page.getByText('No currency matches.')).toBeVisible();
  await page.getByLabel('Search currencies').fill('');
  const name = page.getByLabel('Profile name (optional)');
  await name.fill('x'.repeat(81));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.field-error')).toHaveText('Use 80 characters or fewer.');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await name.fill('Sam');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue offline' }).click();

  await page.getByLabel('Opening balance (optional)').fill('12.345');
  await expect(page.getByTestId('opening-preview')).toHaveCount(0);
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.locator('.field-error')).toHaveText(
    'Enter an amount like 1250.50, with up to 2 decimal places.',
  );
  await page.getByLabel('Opening balance (optional)').fill('');
  await page.getByLabel('Wallet name').fill('   ');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(page.locator('.field-error')).toHaveText('Enter a name of up to 80 characters.');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
});

test('goes back without losing entries', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Profile name (optional)').fill('Sara');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Profile name (optional)')).toHaveValue('Sara');
});

test('moves focus to each step heading', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Set up your profile' })).toBeFocused();
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on any step (${language})`, async ({ page }) => {
    await page.goto('/');
    if (language === 'ar') await page.getByRole('radio', { name: 'العربية' }).click();
    const check = async (step: string) => {
      // Analyse the settled page: Next restores the title just after a screen change.
      await expect(page).toHaveTitle(/\S/);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations, `${step}: ${JSON.stringify(results.violations, null, 1)}`).toEqual(
        [],
      );
    };
    await check('language');
    await page.getByRole('button', { name: tr(language, 'common.continue') }).click();
    await check('profile');
    await page.getByRole('button', { name: tr(language, 'common.continue') }).click();
    await check('privacy');
    await page.getByRole('button', { name: tr(language, 'onboarding.continueOffline') }).click();
    await expect(
      page.getByRole('heading', { name: tr(language, 'onboarding.wallet.title') }),
    ).toBeVisible();
    await check('wallet');
  });
}

test('only talks to its own origin', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(ORIGIN)) foreign.push(request.url());
  });
  await onboard(page, { opening: '5' });
  expect(foreign).toEqual([]);
});
