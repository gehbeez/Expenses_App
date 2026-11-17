import type { Page } from '@playwright/test';
import { expect, moreDetails, onboard, pickCategory, tab, test } from './fixtures.ts';
import { addEntry, toArabic } from './routes.ts';

// Phase 2 PR 2D (EP-090): the compact S04. What it saves is covered by transactions.spec
// (AT-01, AT-02, AT-06, OFFLINE-CHAOS-1); this checks the form's layout and shortcuts.

const inView = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      const nav = document.querySelector('nav.nav')?.getBoundingClientRect();
      // On phones the tab bar covers the bottom of the screen; from 1,024 px it is a sidebar.
      const bottom = nav && nav.width >= window.innerWidth - 1 ? nav.top : window.innerHeight;
      return r.top >= 0 && r.bottom <= bottom + 0.5 && r.width > 0;
    });

test('on a 390 × 844 phone a new expense shows type, amount, wallet, category, date and Save', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await onboard(page, { opening: '100' });
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  for (const selector of [
    '.segmented-type',
    '#tx-amount',
    '#tx-wallet',
    '#tx-category',
    '#tx-date',
    'form .form-bar button[type="submit"]',
  ]) {
    expect(await inView(page, selector), selector).toBe(true);
  }
});

test('a recent category takes one tap: amount, category chip, Save', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await addEntry(page, '5', 'Transport');
  await addEntry(page, '6', 'Groceries');
  await tab(page, 'home');
  await tab(page, 'add');
  const chips = page.getByTestId('recent-categories').getByRole('button');
  // Newest first.
  await expect(chips).toHaveText(['Groceries', 'Transport']);
  await page.locator('#tx-amount').fill('7');
  await chips.filter({ hasText: 'Transport' }).click();
  await expect(chips.filter({ hasText: 'Transport' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tx-category')).toContainText('Transport');
  await page.locator('form .form-bar button[type="submit"]').click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('detail-amount')).toContainText('7.00');
  await expect(page.locator('main')).toContainText('Transport');
  // Income offers its own recent categories: none yet.
  await tab(page, 'add');
  await page.getByRole('radio', { name: 'Income' }).click();
  await expect(page.getByTestId('recent-categories')).toHaveCount(0);
});

test('More details is closed for a new entry and open when one of its fields has a value', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'add');
  const details = page.locator('main details.more-details');
  await expect(details).not.toHaveAttribute('open');
  await page.locator('#tx-amount').fill('9');
  await pickCategory(page, 'Groceries');
  await moreDetails(page);
  await page.getByLabel('Priority (optional)').selectOption('essential');
  await page.locator('form .form-bar button[type="submit"]').click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await expect(details).toHaveAttribute('open');
  await expect(page.getByLabel('Priority (optional)')).toHaveValue('essential');
});

test('a missing category is reported at the category picker, which takes focus', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'add');
  await page.locator('#tx-amount').fill('9');
  await page.locator('form .form-bar button[type="submit"]').click();
  await expect(page.locator('#tx-category')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#tx-category')).toBeFocused();
  await expect(page.locator('#tx-category-error')).toHaveText('Choose a category.');
});

// The owner asked for 200% text checks in both languages (2026-11-17).
for (const language of ['en', 'ar'] as const) {
  test(`200% text: no sideways scroll, and Save stays above the tab bar (${language})`, async ({
    page,
  }) => {
    await onboard(page, { opening: '100' });
    if (language === 'ar') await toArabic(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 375, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await tab(page, 'home');
      await tab(page, 'add');
      await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways, `${language} at ${width} px`).toBe(0);
      expect(
        await inView(page, 'form .form-bar button[type="submit"]'),
        `Save at ${width} px`,
      ).toBe(true);
    }
  });
}
