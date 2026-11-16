import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, onboard, test, tr } from './fixtures.ts';

// Phase 2 PR 2A: the sheet, tree picker, category and wallet selectors, compact controls and
// category colours, tested on the component gallery. The gallery exists only in builds made
// with NEXT_PUBLIC_DESIGN_GALLERY=1 (CI does this); other builds skip these tests.

async function openGallery(page: Page, language: 'en' | 'ar' = 'en') {
  // The gallery has no in-app link, and Playwright's WebKit here drops storage on a full page
  // load, so it would land on onboarding again (see android-e2e-setup notes).
  test.skip(test.info().project.name === 'webkit', 'WebKit drops storage on a full page load');
  await onboard(page, { language });
  await page.goto('/design-system/');
  const shown = await page
    .locator('[data-screen-id="design-system"]')
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  test.skip(!shown, 'Gallery not in this build (NEXT_PUBLIC_DESIGN_GALLERY=1)');
}

test('category selector: recent, search, select, focus returns, Escape closes', async ({
  page,
}) => {
  await openGallery(page);
  const trigger = page.locator('#gallery-category');
  await expect(trigger).toContainText('Transport › Fuel');
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Category' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Recent')).toBeVisible();
  // The selected category's branch is open, and its row is marked current.
  await expect(sheet.locator('.tree-option[aria-current="true"]')).toContainText('Fuel');

  await sheet.getByRole('searchbox').fill('bak');
  await expect(sheet.locator('.tree-option')).toHaveText(['Groceries', 'Bakery']);
  await sheet.getByRole('button', { name: 'Bakery' }).click();
  await expect(sheet).toBeHidden();
  await expect(trigger).toContainText('Groceries › Bakery');
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toContainText('Groceries › Bakery');
});

test('tree picker: toggles expand and collapse; no match shows a message', async ({ page }) => {
  await openGallery(page);
  await page.locator('#gallery-category').click();
  const sheet = page.getByRole('dialog', { name: 'Category' });
  const toggle = sheet.getByRole('button', { name: 'Show subcategories of Dining out' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(
    sheet.getByRole('button', { name: 'Hide subcategories of Dining out' }),
  ).toHaveAttribute('aria-expanded', 'true');
  await expect(sheet.locator('.tree-option', { hasText: 'Coffee shops' })).toBeVisible();
  await sheet.getByRole('searchbox').fill('zzz');
  await expect(sheet.getByRole('status')).toHaveText(tr('en', 'ds.noMatches'));
});

test('tree picker in Arabic: Arabic search finds a subcategory', async ({ page }) => {
  await openGallery(page, 'ar');
  await page.locator('#gallery-category').click();
  const sheet = page.getByRole('dialog', { name: 'الفئة' });
  await sheet.getByRole('searchbox').fill('المخبز');
  await sheet.getByRole('button', { name: 'المخبز' }).click();
  await expect(page.locator('#gallery-category')).toContainText('البقالة › المخبز');
});

test('wallet selector: a disabled wallet cannot be chosen', async ({ page }) => {
  await openGallery(page);
  const trigger = page.locator('#gallery-wallet');
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Wallet' });
  await expect(sheet.getByRole('button', { name: /Travel/ })).toBeDisabled();
  await sheet.getByRole('button', { name: /Main bank/ }).click();
  await expect(trigger).toContainText('Main bank');
});

test('compact button: 40 px on screen, 48 px to touch', async ({ page }) => {
  await openGallery(page);
  const button = page.locator('.button-compact').first();
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -100));
  const box = (await button.boundingBox())!;
  expect(Math.round(box.height)).toBe(40);
  // A point 3 px above the drawn button still hits it.
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest('button')?.className ?? '',
    [box.x + box.width / 2, box.y - 3],
  );
  expect(hit).toContain('button-compact');
});

test('category colours follow the S11 colour in both themes', async ({ page }) => {
  await openGallery(page);
  const red = page.getByRole('img', { name: 'Red' });
  const bg = () => red.evaluate((el) => getComputedStyle(el.parentElement!).backgroundColor);
  expect(await bg()).toBe('rgb(253, 236, 236)');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await bg()).toBe('rgb(61, 28, 32)');
});

for (const language of ['en', 'ar'] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: gallery with an open picker (${language}, ${scheme})`, async ({ page }) => {
      await openGallery(page, language);
      await page.emulateMedia({ colorScheme: scheme });
      await page.locator('#gallery-category').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
  }
}
