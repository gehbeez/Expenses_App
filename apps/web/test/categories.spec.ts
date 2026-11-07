import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { categoryTreeMarks, translate } from '@expense-planner/ui';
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
    await row(page, parent).locator('summary').click();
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
  await addCategory(page, 'Bakery', 'Food & dining');

  // Collapse and expand the group.
  await page.getByRole('button', { name: 'Hide subcategories of Food & dining' }).click();
  await expect(row(page, 'Coffee shops')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show subcategories of Food & dining' }).click();
  await expect(row(page, 'Coffee shops')).toBeVisible();

  // Duplicate name under the same main category.
  await row(page, 'Food & dining').locator('summary').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Add subcategory' }).click();
  await page.getByLabel('Name', { exact: true }).fill('coffee SHOPS');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(s11(page).getByRole('alert')).toHaveText(
    'A category with this name already exists here.',
  );
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Subcategories are not offered as main categories, so no third level can be chosen.
  await row(page, 'Bakery').locator('summary').click();
  await row(page, 'Bakery').getByRole('button', { name: 'Edit' }).click();
  await expect(
    page.getByLabel('Main category').locator('option', { hasText: 'Coffee shops' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Search finds a subcategory inside its group.
  await page.getByLabel('Search categories').fill('coffee');
  await expect(row(page, 'Food & dining')).toBeVisible();
  await expect(row(page, 'Coffee shops')).toBeVisible();
  await expect(row(page, 'Bakery')).toHaveCount(0);
});

test('edits icon and color, archives and restores, and moves categories', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await openCategories(page);
  await goOffline(page);
  await addCategory(page, 'Food & dining');
  await row(page, 'Food & dining').locator('summary').click();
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
  await row(page, 'Food & dining').locator('summary').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Move up' }).click();
  await expect.poll(names).not.toEqual(before);
  const after = await names();
  expect(after.indexOf('Food & dining')).toBe(before.indexOf('Food & dining') - 1);

  await row(page, 'Food & dining').locator('summary').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Archive' }).click();
  await expect(row(page, 'Food & dining')).toContainText('Archived');
  await row(page, 'Food & dining').locator('summary').click();
  await row(page, 'Food & dining').getByRole('button', { name: 'Restore' }).click();
  await expect(row(page, 'Food & dining')).not.toContainText('Archived');
});

for (const language of ['en', 'ar'] as const) {
  test(`EP-083 (${language}): a compact tree with a menu on each row`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await onboard(page, { opening: '1000', language });
    await tab(page, 'more');
    await page.locator('a[href*="categories"]').first().click();
    const text = (key: Parameters<typeof translate>[1], values?: Record<string, string>) =>
      translate(language, key, values);
    const transport = language === 'en' ? 'Transport' : 'المواصلات';
    const parking = language === 'en' ? 'Parking' : 'مواقف السيارات';
    const groceries = language === 'en' ? 'Groceries' : 'البقالة';
    const marks = categoryTreeMarks(language);
    const main = page.locator(`[data-category="${transport}"]`);
    const sub = page.locator(`[data-category="${parking}"]`);

    // Groups start closed; one row holds the mark, name and count, with no sideways scroll.
    await expect(sub).toHaveCount(0);
    await expect(main.locator('.category-mark')).toHaveText(marks.closed);
    await expect(main.getByText('(2)')).toBeVisible();
    const size = async (locator: Locator) => (await locator.boundingBox())!;
    expect((await size(main)).height).toBeLessThan(56);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(1500);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);

    // A category with no subcategories has nothing to open, and its name stays aligned.
    const none = page.locator(`[data-category="${groceries}"]`);
    await expect(none.getByText('(0)')).toBeVisible();
    await expect(none.locator('button.category-main')).toHaveCount(0);
    // Measured at the name's inline start, past the same mark and folder as an openable row.
    const edge = async (locator: Locator) => {
      const b = await size(locator);
      return language === 'ar' ? b.x + b.width : b.x;
    };
    expect(await edge(none.locator('.category-name'))).toBe(
      await edge(main.locator('.category-name')),
    );

    // Tapping the row opens and closes the group.
    await main.locator('button.category-main').click();
    await expect(main.locator('button.category-main')).toHaveAttribute('aria-expanded', 'true');
    await expect(main.locator('.category-mark')).toHaveText(marks.open);
    await expect(sub.locator('.category-mark')).toHaveText(marks.branch);

    // Touch targets, and the menu button at the inline end in either direction.
    for (const target of [main.locator('button.category-main'), main.locator('summary')]) {
      expect((await size(target)).height).toBeGreaterThanOrEqual(44);
    }
    expect((await size(main.locator('summary'))).width).toBeGreaterThanOrEqual(44);
    const button = await size(main.locator('summary'));
    const name = await size(main.locator('.category-name'));
    expect(language === 'ar' ? button.x < name.x : button.x > name.x).toBe(true);
    // The subcategory is indented from the inline start.
    const subMark = await size(sub.locator('.category-mark'));
    const mainMark = await size(main.locator('.category-mark'));
    if (language === 'ar') {
      expect(subMark.x + subMark.width).toBeLessThan(mainMark.x + mainMark.width);
    } else {
      expect(subMark.x).toBeGreaterThan(mainMark.x);
    }

    // The main category's menu, inside the screen.
    await main.locator('summary').click();
    const panel = main.locator('.category-menu-panel');
    await expect(panel.getByRole('button')).toHaveText([
      text('cat.addSub'),
      text('cat.edit'),
      text('cat.moveUp'),
      text('cat.moveDown'),
      text('cat.moveTo'),
      text('cat.archive'),
      text('cat.delete'),
    ]);
    const box = await size(panel);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    for (const item of await panel.getByRole('button').all()) {
      expect((await size(item)).height).toBeGreaterThanOrEqual(44);
    }
    const axe = await new AxeBuilder({ page }).include('[data-screen-id="S11"]').analyze();
    expect(axe.violations).toEqual([]);

    // Escape closes the menu and returns focus; a click elsewhere closes it too.
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(main.locator('summary')).toBeFocused();
    await main.locator('summary').click();
    await page.locator('h1').click();
    await expect(panel).toBeHidden();

    // A subcategory has its own menu, with no Add subcategory; Move to opens the main category.
    await sub.locator('summary').click();
    await expect(sub.getByRole('button', { name: text('cat.addSub') })).toHaveCount(0);
    await sub.getByRole('button', { name: text('cat.moveTo') }).click();
    await expect(page.locator('#category-parent')).toBeFocused();
    await page.getByRole('button', { name: text('common.cancel') }).click();

    // Closing the group, then a search that opens it again.
    await main.locator('button.category-main').click();
    await expect(sub).toHaveCount(0);
    await page.locator('#category-search').fill(parking);
    await expect(sub).toBeVisible();
    await page.locator('#category-search').fill('');
    await expect(sub).toHaveCount(0);
  });
}

for (const language of ['en', 'ar'] as const) {
  test(`S04 category search shows the path and saves the subcategory (${language})`, async ({
    page,
  }) => {
    await onboard(page, { opening: '1000', language });
    const main = language === 'en' ? 'Transport' : 'المواصلات';
    await tab(page, 'more');
    await page.locator('a[href*="categories"]').first().click();
    await page.locator(`[data-category="${main}"]`).locator('summary').click();
    await page
      .locator(`[data-category="${main}"]`)
      .getByRole('button', { name: translate(language, 'cat.addSub') })
      .click();
    await page.locator('#category-name').fill('Tolls');
    await page.locator('form button[type=submit]').click();
    await expect(page.locator('[data-category="Tolls"]')).toBeVisible();

    await tab(page, 'add');
    await page.locator('#tx-amount').fill('18');
    // A built-in category is found by its English and Arabic names in either language.
    await page.locator('#tx-category-search').fill(language === 'en' ? 'المواصلات' : 'transport');
    await expect(page.getByTestId('category-hits').getByRole('button')).toHaveText([
      main,
      `${main} › ${language === 'en' ? 'Parking' : 'مواقف السيارات'}`,
      `${main} › ${language === 'en' ? 'Car maintenance' : 'صيانة السيارة'}`,
      `${main} › Tolls`,
    ]);
    await page.locator('#tx-category-search').fill('nothing like this');
    await expect(page.getByTestId('category-hits')).toHaveCount(0);
    await page.locator('#tx-category-search').fill('toll');
    await page.getByRole('button', { name: `${main} › Tolls` }).click();
    await expect(page.getByTestId('category-path')).toContainText(`${main} › Tolls`);
    await expect(page.locator('#tx-category-search')).toHaveValue('');
    await page
      .getByRole('button', { name: translate(language, 'common.save'), exact: true })
      .click();
    await expect(page.getByText(`${main} › Tolls`).first()).toBeVisible();
  });
}

for (const language of ['en', 'ar'] as const) {
  test(`EP-081 (${language}): starter subcategories; a move confirms only when records are affected`, async ({
    page,
  }) => {
    await onboard(page, { opening: '1000', language });
    const groceries = language === 'en' ? 'Groceries' : 'البقالة';
    const fuel = language === 'en' ? 'Fuel' : 'الوقود';
    const transport = language === 'en' ? 'Transport' : 'المواصلات';
    const parking = language === 'en' ? 'Parking' : 'مواقف السيارات';
    const confirm = translate(language, 'cat.confirmMove');
    const openCategoriesHere = async () => {
      await tab(page, 'more');
      await page.locator('a[href*="categories"]').first().click();
    };
    const moveUnderTransport = async (name: string) => {
      const row = page.locator(`[data-category="${name}"]`);
      await row.locator('summary').click();
      await row.getByRole('button', { name: translate(language, 'cat.edit'), exact: true }).click();
      await page.locator('#category-parent').selectOption({ label: transport });
      await page.locator('form button[type=submit]').click();
    };
    await openCategoriesHere();
    await page.locator(`[data-category="${transport}"] button.category-main`).click();
    await expect(page.locator(`[data-category="${parking}"]`)).toBeVisible();

    // Nothing names Fuel: it moves at once, with no question.
    await moveUnderTransport(fuel);
    await expect(page.locator('form button[type=submit]')).toHaveCount(0);
    await expect(page.locator(`[data-category="${transport}"]`).getByText(/3/)).toBeVisible();

    // An expense names Groceries: the first save only asks, and nothing moves until confirmed.
    await tab(page, 'add');
    await page.locator('#tx-amount').fill('25');
    await page.locator('#tx-category').selectOption({ label: groceries });
    await page
      .getByRole('button', { name: translate(language, 'common.save'), exact: true })
      .click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await openCategoriesHere();
    await moveUnderTransport(groceries);
    await expect(page.getByRole('button', { name: confirm })).toBeVisible();
    await expect(page.getByText(translate(language, 'cat.moveWarning'))).toBeVisible();
    await expect(page.locator(`[data-category="${transport}"]`).getByText(/3/)).toBeVisible();
    await page.getByRole('button', { name: confirm }).click();
    await expect(page.locator('form button[type=submit]')).toHaveCount(0);
    await expect(page.locator(`[data-category="${transport}"]`).getByText(/4/)).toBeVisible();
  });
}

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
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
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
