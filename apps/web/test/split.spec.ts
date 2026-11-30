import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import {
  chooseBudgetCategories,
  expect,
  goOffline,
  onboard,
  pickCategory,
  tab,
  test,
} from './fixtures.ts';

// EP-048 PR B (ADR-022): split an expense across categories on S04, offline, in both languages;
// S05 lists the lines, S03 marks the row, S08 counts only its lines (D3 refunds are unit-tested).

const LABELS = {
  en: { groceries: 'Groceries', housing: 'Housing & rent' },
  ar: { groceries: 'البقالة', housing: 'السكن والإيجار' },
} as const;

async function splitExpense(page: Page, language: Language, lines: [string, string][]) {
  const t = (key: Parameters<typeof translate>[1], v?: Record<string, string>) =>
    translate(language, key, v);
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await page.locator('#tx-amount').fill('42');
  await page.getByTestId('split-toggle').click();
  await expect(page.getByTestId('split-line')).toHaveCount(2);
  for (const [i, [category, amount]] of lines.entries()) {
    if (i >= 2) await page.getByRole('button', { name: t('tx.split.add') }).click();
    await pickCategory(page, category, `tx-split-category-${i}`);
    await page.locator(`#tx-split-amount-${i}`).fill(amount);
  }
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Parameters<typeof translate>[1], v?: Record<string, string>) =>
    translate(language, key, v);
  const names = LABELS[language];

  test(`split an expense (${language}): lines must add up, S05 lists them, S03 marks the row`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '500' });
    await goOffline(page);
    await splitExpense(page, language, [
      [names.groceries, '30'],
      [names.housing, '11'],
    ]);
    // D4: what is left is shown; Save waits until the lines add up (D8).
    await expect(page.getByTestId('split-left')).toContainText('1.00');
    // D6: no template or recurring rule from a split.
    await expect(page.getByTestId('split-no-template')).toBeVisible();
    await expect(page.getByRole('button', { name: t('rec.make') })).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).include('main').analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    await page.locator('form .form-bar button[type="submit"]').click();
    await expect(page.locator('#error-split')).toHaveText(t('tx.error.split'));
    await expect(page.locator('#tx-split-amount-0')).toBeFocused();
    // "Put the rest here" fills the second line.
    await page
      .getByRole('button', { name: t('tx.split.rest') })
      .nth(1)
      .click();
    await expect(page.locator('#tx-split-amount-1')).toHaveValue('12.00');
    await expect(page.getByTestId('split-left')).toHaveText(t('tx.split.done'));
    await page.locator('form .form-bar button[type="submit"]').click();

    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await expect(page.getByTestId('detail-amount')).toContainText('42.00');
    const facts = page.getByTestId('split-facts').getByRole('listitem');
    await expect(facts).toHaveCount(2);
    await expect(facts.nth(0)).toContainText(names.groceries);
    await expect(facts.nth(0)).toContainText('30.00');
    await expect(facts.nth(1)).toContainText(names.housing);
    await expect(facts.nth(1)).toContainText('12.00');
    await expect(page.getByRole('link', { name: t('rec.make') })).toHaveCount(0);

    await tab(page, 'transactions');
    const row = page.getByTestId('history-row').first();
    await expect(row).toContainText(t('txlist.split'));
    await expect(row).toContainText(t('txlist.splitCount', { count: '2' }));
    await expect(row).toContainText('42.00');
  });

  test(`a budget counts only its line of a split (${language})`, async ({ page }) => {
    await onboard(page, { language, opening: '500' });
    await goOffline(page);
    await splitExpense(page, language, [
      [names.groceries, '30'],
      [names.housing, '12'],
    ]);
    await page.locator('form .form-bar button[type="submit"]').click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await tab(page, 'budget');
    await page
      .getByRole('link', { name: t('bud.add') })
      .first()
      .click();
    await page.getByLabel(t('bud.name')).fill('Food');
    await page.getByLabel(t('bud.amount')).fill('500');
    await chooseBudgetCategories(page, [names.groceries]);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    const card = page.locator('[data-budget="Food"]');
    await expect(card.getByTestId('budget-spent')).toContainText('30.00');
  });
}

test('editing the lines posts nothing and turns the split off again', async ({ page }) => {
  await onboard(page, { opening: '500' });
  await splitExpense(page, 'en', [
    ['Groceries', '30'],
    ['Housing & rent', '12'],
  ]);
  await page.locator('form .form-bar button[type="submit"]').click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByTestId('split-line')).toHaveCount(2);
  await page.locator('#tx-split-amount-0').fill('20');
  await page.locator('#tx-split-amount-1').fill('22');
  await page.locator('form .form-bar button[type="submit"]').click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('split-facts')).toContainText('22.00');
  await expect(page.locator('main')).toContainText('Edited');
  // Back to one category: the first line's category is kept.
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByTestId('split-toggle').click();
  await expect(page.locator('#tx-category')).toContainText('Groceries');
  await page.locator('form .form-bar button[type="submit"]').click();
  await expect(page.getByTestId('split-facts')).toHaveCount(0);
});

test('at 320 px in Arabic a three-line split does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await onboard(page, { language: 'ar', opening: '500' });
  await splitExpense(page, 'ar', [
    ['البقالة', '20'],
    ['السكن والإيجار', '12'],
    ['المواصلات', '10'],
  ]);
  await expect(page.getByTestId('split-line')).toHaveCount(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
