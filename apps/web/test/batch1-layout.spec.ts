import type { Page } from '@playwright/test';
import { chooseBudgetCategories, expect, onboard, tab, test } from './fixtures.ts';
import { addEntry, ROUTES, show, toArabic } from './routes.ts';

// Batch 1 (Wallets, Budgets, Statistics charts): layout and the figures the new parts show.
// What the screens count is covered by wallets.spec, budgets.spec and statistics.spec.

async function seed(page: Page) {
  await onboard(page, { opening: '1000' });
  await addEntry(page, '85', 'Groceries');
  await addEntry(page, '20', 'Transport');
  await tab(page, 'budget');
  await page.getByRole('link', { name: 'Create budget' }).first().click();
  await page.getByLabel('Name').fill('Food');
  await page.getByLabel('Monthly limit').fill('100');
  await chooseBudgetCategories(page, ['Groceries']);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-budget="Food"]')).toBeVisible();
}

test('S06 available cash equals Home available cash', async ({ page }) => {
  await seed(page);
  await tab(page, 'home');
  const home = await page.getByTestId('balances-available').innerText();
  await tab(page, 'wallets');
  const summary = page.getByTestId('totals');
  await expect(summary).toContainText('Available cash');
  await expect(summary.locator('dd').first()).toHaveText(home.trim());
});

test('S08 month summary: budgeted, spent and left to spend', async ({ page }) => {
  await seed(page);
  await tab(page, 'budget');
  const summary = page.getByTestId('budget-totals');
  await expect(summary).toContainText('SAR 100.00');
  await expect(summary).toContainText('SAR 85.00');
  await expect(summary.getByTestId('budget-left')).toHaveText('SAR 15.00');
});

test('S09 removes a chosen category with its chip', async ({ page }) => {
  await seed(page);
  await page.locator('[data-budget="Food"]').getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Remove Groceries' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S09"]').getByRole('alert')).toBeVisible();
  await expect(page.locator('#budget-categories')).toBeFocused();
});

test('S10 chart figures equal the ranking beside them (D3)', async ({ page }) => {
  await seed(page);
  const s10 = ROUTES.find((r) => r.name === 'S10');
  if (!s10) throw new Error('S10');
  await show(page, s10);
  const chart = await page
    .getByTestId('stats-donut')
    .locator('.donut-table [data-testid="amount"]')
    .allInnerTexts();
  const ranking = await page.getByTestId('ranking-expense').locator('.bar-value').allInnerTexts();
  // Ranking text is isolated for Arabic (U+2066 to U+2069); the figures are what count.
  const plain = (x: string) => x.replace(/[\u2066-\u2069]/g, '').replace(/\s/g, ' ');
  expect(chart.map(plain)).toEqual(ranking.map(plain));
});

// The owner asked for 200% text checks in both languages (2026-11-17).
for (const language of ['en', 'ar'] as const) {
  test(`200% text: S06 to S10 never scroll sideways or clip an amount (${language})`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await seed(page);
    if (language === 'ar') await toArabic(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 375, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ROUTES.filter((r) =>
        ['S06', 'S07', 'S08', 'S09', 'S10'].includes(r.name),
      )) {
        await show(page, route);
        const problems = await page.evaluate(() => {
          const clipped: string[] = [];
          for (const value of document.querySelectorAll('main .amount-value')) {
            if (value.closest('.visually-hidden')) continue;
            const box = value.closest('.card, .wallet-tile, .balance-card, li');
            if (!box) continue;
            const a = value.getBoundingClientRect();
            const b = box.getBoundingClientRect();
            if (a.right > b.right + 0.5 || a.left < b.left - 0.5)
              clipped.push(value.textContent ?? '');
          }
          const root = document.documentElement;
          return { clipped, sideways: root.scrollWidth - root.clientWidth };
        });
        expect(problems, `${route.name}, ${language} at ${width} px`).toEqual({
          clipped: [],
          sideways: 0,
        });
      }
    }
  });
}
