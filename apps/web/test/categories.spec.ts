import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-015 part 1: S11 categories with two levels (ADR-017) and the S04 subcategory picker.
// Loaded online once, then used offline; moves use in-app links (WebKit storage, EP-010).

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

const s11 = (page: Page) => page.locator('[data-screen-id="S11"]');
const row = (page: Page, name: string) => page.locator(`.category-row[data-category="${name}"]`);

async function openCategories(page: Page, name = 'Categories') {
  await tab(page, 'more');
  await page.getByRole('link', { name }).click();
  await expect(s11(page)).toBeVisible();
}

async function addCategory(page: Page, name: string, parent?: string) {
  if (parent) {
    await row(page, parent).getByText(`Actions for ${parent}`).click();
    await row(page, parent).getByRole('button', { name: 'Add subcategory' }).click();
  } else {
    await s11(page).getByRole('button', { name: 'Add category' }).first().click();
  }
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row(page, name)).toBeVisible();
}

test('creates main categories and subcategories offline; rejects a third level and duplicates', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await openCategories(page);
  await goOffline(page);
  await addCategory(page, 'Food & dining');
  await addCategory(page, 'Coffee shops', 'Food & dining');
  await addCategory(page, 'Restaurants', 'Food & dining');

  // Collapse and expand the group.
  await page.getByRole('button', { name: 'Hide subcategories of Food & dining' }).click();
  await expect(row(page, 'Coffee shops')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show subcategories of Food & dining' }).click();
  await expect(row(page, 'Coffee shops')).toBeVisible();

  // Duplicate name under the same main category.
  await row(page, 'Food & dining').getByText('Actions for Food & dining').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Add subcategory' }).click();
  await page.getByLabel('Name', { exact: true }).fill('coffee SHOPS');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(s11(page).getByRole('alert')).toHaveText(
    'A category with this name already exists here.',
  );
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Subcategories are not offered as main categories, so no third level can be chosen.
  await row(page, 'Restaurants').getByText('Actions for Restaurants').click();
  await row(page, 'Restaurants').getByRole('button', { name: 'Edit' }).click();
  await expect(
    page.getByLabel('Main category').locator('option', { hasText: 'Coffee shops' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Search finds a subcategory inside its group.
  await page.getByLabel('Search categories').fill('coffee');
  await expect(row(page, 'Food & dining')).toBeVisible();
  await expect(row(page, 'Coffee shops')).toBeVisible();
  await expect(row(page, 'Restaurants')).toHaveCount(0);
});

test('edits icon and color, archives and restores, and moves categories', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await openCategories(page);
  await goOffline(page);
  await addCategory(page, 'Food & dining');
  await row(page, 'Food & dining').getByText('Actions for Food & dining').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Icon (optional)').selectOption({ label: '☕ Coffee' });
  await page.getByLabel('Color (optional)').selectOption({ label: 'Blue' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row(page, 'Food & dining')).toContainText('☕');

  const names = () =>
    s11(page)
      .locator('.category-group > .category-row')
      .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-category')));
  const before = await names();
  await row(page, 'Food & dining').getByText('Actions for Food & dining').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Move up' }).click();
  await expect.poll(names).not.toEqual(before);
  const after = await names();
  expect(after.indexOf('Food & dining')).toBe(before.indexOf('Food & dining') - 1);

  await row(page, 'Food & dining').getByText('Actions for Food & dining').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Archive' }).click();
  await expect(row(page, 'Food & dining')).toContainText('Archived');
  await row(page, 'Food & dining').getByText('Actions for Food & dining').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Restore' }).click();
  await expect(row(page, 'Food & dining')).not.toContainText('Archived');
});

test('S04: main category then optional subcategory; history shows Main › Sub', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await openCategories(page);
  await goOffline(page);
  await addCategory(page, 'Food & dining');
  await addCategory(page, 'Coffee shops', 'Food & dining');

  await tab(page, 'add');
  await page.getByLabel('Amount').fill('18');
  await expect(page.getByLabel('Subcategory (optional)')).toHaveCount(0);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Food & dining' });
  await page.getByLabel('Subcategory (optional)').selectOption({ label: 'Coffee shops' });
  // Changing the main category drops the subcategory.
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Groceries' });
  await expect(page.getByLabel('Subcategory (optional)')).toHaveCount(0);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Food & dining' });
  await page.getByLabel('Subcategory (optional)').selectOption({ label: 'Coffee shops' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Food & dining › Coffee shops')).toBeVisible();

  await tab(page, 'more');
  await page.getByRole('link', { name: 'Transactions' }).click();
  await expect(page.getByTestId('history-row')).toContainText('Food & dining › Coffee shops');
});

test('Arabic: categories screen runs right to left', async ({ page }) => {
  await onboard(page, { language: 'ar', opening: '100' });
  await openCategories(page, 'الفئات');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(row(page, 'البقالة')).toBeVisible();
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S11 (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '100' });
    await openCategories(page, language === 'en' ? 'Categories' : 'الفئات');
    await expect(page).toHaveTitle(/\S/);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
}
