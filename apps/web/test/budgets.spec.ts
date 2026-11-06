import AxeBuilder from '@axe-core/playwright';
import { translate } from '@expense-planner/ui';
import type { Page } from '@playwright/test';
import { expect, goOffline, onboard, test } from './fixtures.ts';

// EP-013: S08/S09 budgets. Done-when: AT-05 passes; periods follow ADR-006 (calendar months).

const NBSP = ' ';

async function tab(page: Page, id: 'home' | 'budget' | 'add' | 'wallets' | 'more') {
  await page.locator(`[data-tab="${id}"]`).click();
}

async function addExpense(page: Page, amount: string, category = 'Groceries') {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: category });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

async function createBudget(page: Page, name: string, limit: string, categories: string[]) {
  await tab(page, 'budget');
  await page.getByRole('link', { name: 'Create budget' }).first().click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Monthly limit').fill(limit);
  for (const c of categories) await page.getByRole('checkbox', { name: c, exact: true }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator(`[data-budget="${name}"]`)).toBeVisible();
}

test('AT-05 offline: a 1,000 SAR food budget with 850 SAR spent shows 85% and a warning', async ({
  page,
}) => {
  await onboard(page, { opening: '5000' });
  await tab(page, 'budget');
  await goOffline(page);
  await expect(page.getByTestId('budgets-empty')).toBeVisible();
  await createBudget(page, 'Food', '1000', ['Groceries', 'Dining out']);
  await addExpense(page, '500');
  await addExpense(page, '350', 'Dining out');
  await addExpense(page, '99', 'Transport'); // outside the budget
  await tab(page, 'budget');
  const card = page.locator('[data-budget="Food"]');
  await expect(card.getByTestId('budget-used')).toHaveText('85% used');
  await expect(card).toHaveAttribute('data-status', 'approaching');
  await expect(card).toContainText('Approaching the limit');
  await expect(card.getByTestId('budget-spent')).toHaveText(`SAR${NBSP}850.00`);
  await expect(card.getByRole('meter')).toHaveAttribute('aria-valuenow', '85');
  // The card opens this month's expenses in its categories.
  await card.getByRole('link', { name: 'Food' }).click();
  await expect(page.getByTestId('history-row')).toHaveCount(2);
  // Another month is empty: calendar-month budgets (ADR-006).
  await tab(page, 'budget');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(card.getByTestId('budget-used')).toHaveText('0% used');
});

test('warns about overlaps, refuses a taken category, edits, archives and restores', async ({
  page,
}) => {
  await onboard(page, { opening: '100' });
  await createBudget(page, 'Groceries', '400', ['Groceries']);
  await page.getByRole('link', { name: 'Create budget' }).first().click();
  await page.getByLabel('Name').fill('Again');
  await page.getByLabel('Monthly limit').fill('10');
  await page.getByRole('checkbox', { name: 'Groceries', exact: true }).check();
  await expect(page.getByTestId('budget-overlap')).toContainText('Overlaps with Groceries');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S09"]').getByRole('alert')).toHaveText(
    'One of these categories already has an active budget.',
  );
  await page.getByRole('button', { name: 'Cancel' }).click();

  const card = page.locator('[data-budget="Groceries"]');
  await card.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByLabel('Monthly limit')).toHaveValue('400.00');
  await page.getByLabel('Monthly limit').fill('500');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(card).toContainText(`SAR${NBSP}500.00`);
  await card.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByTestId('budgets-empty')).toBeVisible();
  await page.getByText('Archived budgets').click();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(card).toBeVisible();
});

for (const language of ['en', 'ar'] as const) {
  test(`EP-082 (${language}): the breakdown shows direct and subcategory spending that add up`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '5000' });
    const dining = language === 'en' ? 'Dining out' : 'المطاعم';
    const coffee = language === 'en' ? 'Coffee' : 'القهوة';
    const save = translate(language, 'common.save');
    await tab(page, 'budget');
    await page
      .getByRole('link', { name: translate(language, 'bud.add') })
      .first()
      .click();
    await page.getByLabel(translate(language, 'bud.name')).fill('Food');
    await page.getByLabel(translate(language, 'bud.amount')).fill('1000');
    await page.getByRole('checkbox', { name: dining, exact: true }).check();
    await page.getByRole('button', { name: save, exact: true }).click();
    const card = page.locator('[data-budget="Food"]');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('budget-breakdown')).toHaveCount(0);

    const spend = async (amount: string, withSub: boolean) => {
      await tab(page, 'add');
      await page.locator('#tx-amount').fill(amount);
      await page.locator('#tx-category').selectOption({ label: dining });
      if (withSub) await page.locator('#tx-subcategory').selectOption({ label: coffee });
      await page.getByRole('button', { name: save, exact: true }).click();
      await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    };
    await spend('100', false); // only on the main category
    await spend('50', true);
    await tab(page, 'budget');
    const lines = card.getByTestId('budget-breakdown').locator('.fact');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toContainText(
      translate(language, 'home.direct').replace('{name}', dining),
    );
    await expect(lines.nth(0)).toContainText('100.00');
    await expect(lines.nth(1)).toContainText(`${dining} › ${coffee}`);
    await expect(lines.nth(1)).toContainText('50.00');
    await expect(card.getByTestId('budget-spent')).toContainText('150.00');
  });
}

for (const language of ['en', 'ar'] as const) {
  test(`has no axe violations on S08 and S09 (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '100' });
    await tab(page, 'budget');
    await expect(page.locator('[data-screen-id="S08"]')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page
      .getByRole('link', { name: language === 'en' ? 'Create budget' : 'إنشاء ميزانية' })
      .first()
      .click();
    await expect(page.locator('[data-screen-id="S09"]')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
