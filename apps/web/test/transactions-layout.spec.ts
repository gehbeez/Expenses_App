import type { Page } from '@playwright/test';
import { expect, onboard, tab, test } from './fixtures.ts';
import { addEntry, toArabic } from './routes.ts';

// Phase 2 PR 2E (EP-091): the S03 rows, chips and filter sheet. What S03 lists and totals is
// covered by history.spec (EP-011), refunds.spec and indicators.spec.

const rows = (page: Page) => page.getByTestId('history-row');

async function seed(page: Page) {
  await onboard(page, { opening: '1000' });
  await addEntry(page, '42.5', 'Groceries');
  await addEntry(page, '3000', 'Salary', true);
  await addEntry(page, '12', 'Transport');
  await tab(page, 'transactions');
  await expect(rows(page)).toHaveCount(3);
}

test('rows are at most 64 px high on a phone and on desktop', async ({ page }) => {
  await seed(page);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const heights = await rows(page).evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().height)),
    );
    for (const h of heights) expect(h, `row at ${width} px`).toBeLessThanOrEqual(64);
  }
});

test('on desktop the columns line up from row to row', async ({ page }) => {
  await seed(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const starts = (selector: string) =>
    rows(page)
      .locator(selector)
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
  for (const column of ['.tx-item-title', '.tx-col-where', '.tx-col-time']) {
    expect(new Set(await starts(column)).size, column).toBe(1);
  }
});

test('a deleted row says so in words', async ({ page }) => {
  await seed(page);
  await rows(page).filter({ hasText: 'Transport' }).getByRole('link').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await tab(page, 'transactions');
  const deleted = page.locator('[data-testid="history-row"][data-voided]');
  await expect(deleted).toContainText('Deleted');
});

test('each active filter is a chip; removing one keeps the others', async ({ page }) => {
  await seed(page);
  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.locator('[data-screen-id="S19"]');
  await sheet.getByRole('checkbox', { name: 'Expense', exact: true }).check();
  await sheet.getByLabel('Minimum amount').fill('20');
  await sheet.getByRole('button', { name: 'Apply' }).click();
  await expect(rows(page)).toHaveCount(1);
  const chips = page.getByRole('group', { name: 'Active filters' });
  await expect(chips.getByRole('button', { name: /^Remove filter/ })).toHaveCount(2);
  await chips.getByRole('button', { name: 'Remove filter: Amount at least 20' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(chips.getByRole('button', { name: 'Remove filter: Expense' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filters on' })).toBeVisible();
});

test('the filter sheet closes with Escape and gives focus back to Filters', async ({ page }) => {
  await seed(page);
  const open = page.getByRole('button', { name: 'Filters' });
  await open.click();
  await expect(page.getByRole('dialog', { name: 'Search and filters' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(open).toBeFocused();
});

// The owner asked for 200% text checks in both languages (2026-11-17).
for (const language of ['en', 'ar'] as const) {
  test(`200% text: no sideways scroll and no clipped amount (${language})`, async ({ page }) => {
    await seed(page);
    if (language === 'ar') await toArabic(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 375, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await tab(page, 'home');
      await tab(page, 'transactions');
      await expect(rows(page)).toHaveCount(3);
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        for (const value of document.querySelectorAll(
          '[data-testid="history-row"] .amount-value',
        )) {
          const row = value.closest('li')?.getBoundingClientRect();
          const r = value.getBoundingClientRect();
          if (row && (r.right > row.right + 0.5 || r.left < row.left - 0.5)) {
            out.push(value.textContent ?? '');
          }
        }
        const root = document.documentElement;
        return { clipped: out, sideways: root.scrollWidth - root.clientWidth };
      });
      expect(problems, `${language} at ${width} px`).toEqual({ clipped: [], sideways: 0 });
    }
  });
}
