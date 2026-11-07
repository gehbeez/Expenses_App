import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-015 part 2: S12/S13 templates. Done-when: template prefill never posts without
// confirmation. Loaded online once, then used offline (in-app links only, WebKit).

async function tab(page: Page, id: 'home' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function openTemplates(page: Page, name = 'Templates') {
  await tab(page, 'more');
  await page.getByRole('link', { name }).click();
  await expect(page.locator('[data-screen-id="S12"]')).toBeVisible();
}

const historyRows = async (page: Page) => {
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  return page.getByTestId('history-row');
};

test('S04 "Save as template", then "Use" fills S04 and posts only on Save', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await tab(page, 'add');
  await goOffline(page);
  await page.getByLabel('Amount').fill('250');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Groceries' });
  await page.getByLabel('Note (optional)').fill('Market');
  await page.getByRole('button', { name: 'Save as template' }).click();
  await page.getByLabel('Template title').fill('Weekly groceries');
  await page.getByRole('button', { name: 'Save as template' }).click();
  await expect(page.getByText('Template saved.')).toBeVisible();
  // Saving the template posted nothing.
  await expect(await historyRows(page)).toHaveCount(0);

  await openTemplates(page);
  await expect(page.getByTestId('template-row')).toContainText('Weekly groceries');
  await expect(page.getByTestId('template-row')).toContainText('Not used yet');
  await page.getByRole('link', { name: 'Use template Weekly groceries' }).click();
  await expect(page.getByTestId('from-template')).toContainText('Weekly groceries');
  await expect(page.getByLabel('Amount')).toHaveValue('250.00');
  await expect(page.getByLabel('Note (optional)')).toHaveValue('Market');
  // Leaving without saving posts nothing.
  await expect(await historyRows(page)).toHaveCount(0);

  await openTemplates(page);
  await page.getByRole('link', { name: 'Use template Weekly groceries' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(await historyRows(page)).toHaveCount(1);
  await openTemplates(page);
  await expect(page.getByTestId('template-row')).toContainText('Last used');
});

test('S13 creates, edits, duplicates, searches, filters by type and deletes', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await openTemplates(page);
  await goOffline(page);
  await expect(page.getByTestId('templates-empty')).toBeVisible();

  await page.getByRole('link', { name: 'Add template' }).click();
  await page.getByLabel('Title').fill('Rent');
  await page.getByLabel('Default wallet (optional)').selectOption({ index: 1 });
  await page.getByLabel('Default amount (optional)').fill('3000');
  await page.getByLabel('Note (optional)').fill('Apartment');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('template-row')).toHaveCount(1);

  await page.getByRole('link', { name: 'Add template' }).click();
  await page.getByLabel('Title').fill('  ');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S13"]').getByRole('alert')).toHaveText(
    'Enter a title of 1 to 80 characters.',
  );
  await page.getByLabel('Title').fill('Pay day');
  await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('template-row')).toHaveCount(2);

  await page.getByLabel('Search templates').fill('apartment');
  await expect(page.getByTestId('template-row')).toHaveCount(1);
  await page.getByLabel('Search templates').fill('');
  await page.getByLabel('Type').selectOption('income');
  await expect(page.getByTestId('template-row')).toHaveText(/Pay day/);
  await page.getByLabel('Type').selectOption('');

  const rent = page.locator('[data-template="Rent"]');
  await rent.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Default amount (optional)').fill('3200');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(rent).toContainText('3,200.00');
  await rent.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.locator('[data-template="Rent (copy)"]')).toBeVisible();
  await page
    .locator('[data-template="Rent (copy)"]')
    .getByRole('button', { name: 'Delete' })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('template-row')).toHaveCount(2);
});

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S12 and S13 (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '100' });
    await openTemplates(page, language === 'en' ? 'Templates' : 'القوالب');
    await expect(page).toHaveTitle(/\S/);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page
      .getByRole('link', { name: language === 'en' ? 'Add template' : 'إضافة قالب' })
      .click();
    await expect(page.locator('[data-screen-id="S13"]')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
