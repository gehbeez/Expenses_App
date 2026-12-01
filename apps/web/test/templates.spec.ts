import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, tab, test, pickCategory, pickWallet } from './fixtures.ts';

// EP-015 part 2: S12/S13 templates. Done-when: template prefill never posts without
// confirmation. Loaded online once, then used offline (in-app links only, WebKit).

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
  await pickCategory(page, 'Groceries');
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
  await pickWallet(page, 'Cash', 'template-wallet');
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

// EP-065 (Batch 7, D3 to D6): favourites first, archive hides a template from S12 and so from
// "Add from template", Restore and Delete in the archived section; nothing posts.
async function addTemplate(page: Page, title: string, amount: string) {
  await page.getByRole('link', { name: 'Add template' }).first().click();
  await page.getByLabel('Title').fill(title);
  await pickWallet(page, 'Cash', 'template-wallet');
  await page.getByLabel('Default amount (optional)').fill(amount);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator(`[data-template="${title}"]`)).toBeVisible();
}

test('S12 favourites sort first; archive, restore and delete post nothing', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await openTemplates(page);
  await goOffline(page);
  await addTemplate(page, 'Coffee', '15');
  await addTemplate(page, 'Rent', '3000');
  await page.getByLabel('Sort by').selectOption('name');
  const titles = page.locator('[data-testid="templates"] [data-testid="template-row"]');
  await expect(titles.first()).toHaveAttribute('data-template', 'Coffee');

  const star = page.getByRole('button', { name: 'Favourite: Rent' });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(titles.first()).toHaveAttribute('data-template', 'Rent');

  await page.locator('[data-template="Coffee"]').getByRole('button', { name: 'Archive' }).click();
  await expect(titles).toHaveCount(1);
  const archived = page.getByTestId('templates-archived');
  await expect(archived.locator('summary')).toHaveText('Archived (1)');
  // Closed by default (D4); its rows offer Restore and Delete, not Use.
  await expect(archived.getByRole('button', { name: 'Restore' })).toBeHidden();
  await archived.locator('summary').click();
  const coffee = archived.locator('[data-template="Coffee"]');
  await expect(coffee.getByRole('link', { name: /Use/ })).toHaveCount(0);
  await coffee.getByRole('button', { name: 'Restore' }).click();
  await expect(titles).toHaveCount(2);
  await expect(page.getByTestId('templates-archived')).toHaveCount(0);

  // Delete stays available for an archived template (D5).
  await page.locator('[data-template="Coffee"]').getByRole('button', { name: 'Archive' }).click();
  await page.getByTestId('templates-archived').locator('summary').click();
  await page
    .getByTestId('templates-archived')
    .locator('[data-template="Coffee"]')
    .getByRole('button', { name: 'Delete' })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('templates-archived')).toHaveCount(0);
  await expect(page.locator('[data-template="Rent"]')).toHaveAttribute('data-favourite', 'true');
  await expect(await historyRows(page)).toHaveCount(0);
});

test('an old link to an archived template fills S04 and offers Restore', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'WebKit here drops storage on a full page load');
  await onboard(page, { opening: '1000' });
  await openTemplates(page);
  await addTemplate(page, 'Rent', '3000');
  const href = await page.getByRole('link', { name: 'Use template Rent' }).getAttribute('href');
  await page.locator('[data-template="Rent"]').getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByTestId('templates-archived')).toBeVisible();
  await expect(page.getByTestId('templates-empty')).toContainText(
    'All your templates are archived.',
  );
  await page.goto(href!);
  await expect(page.getByTestId('from-template')).toContainText('Rent');
  await expect(page.getByLabel('Amount')).toHaveValue('3000.00');
  const note = page.getByTestId('template-archived-note');
  await expect(note).toContainText('This template is archived');
  await note.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Template restored.')).toBeVisible();
  await openTemplates(page);
  await expect(page.locator('[data-template="Rent"]')).toBeVisible();
  await expect(page.getByTestId('templates-archived')).toHaveCount(0);
});

for (const language of ['en', 'ar'] as const) {
  test(`S12 with a favourite and an archived template has no axe violations (${language})`, async ({
    page,
  }) => {
    const en = language === 'en';
    await onboard(page, { language, opening: '100' });
    await openTemplates(page, en ? 'Templates' : 'القوالب');
    for (const title of ['A', 'B']) {
      await page
        .getByRole('link', { name: en ? 'Add template' : 'إضافة قالب' })
        .first()
        .click();
      await page.getByLabel(en ? 'Title' : 'العنوان').fill(title);
      await page.getByRole('button', { name: en ? 'Save' : 'حفظ', exact: true }).click();
      await expect(page.locator(`[data-template="${title}"]`)).toBeVisible();
    }
    await page.getByRole('button', { name: en ? 'Favourite: A' : 'مفضّل: A' }).click();
    await page
      .locator('[data-template="B"]')
      .getByRole('button', { name: en ? 'Archive' : 'أرشفة' })
      .click();
    const section = page.getByTestId('templates-archived');
    await expect(section.locator('summary')).toHaveText(en ? 'Archived (1)' : 'المؤرشفة (1)');
    await section.locator('summary').click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
