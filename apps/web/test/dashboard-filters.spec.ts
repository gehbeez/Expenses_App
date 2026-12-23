import { expect, onboard, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// Batch 14, PR 14-3 (dashboard framework v2): S08, S10, S21 and S23 keep their filters in the
// address (ADR-046), so a reload, Back or a link opens them as they were left. A malformed value
// falls back to the default, never to a guess.

test('S10: period, trend unit and a custom range survive a reload and Back', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await more(page, 'statistics');
  await page.locator('#stats-range').selectOption('thisYear');
  await page.locator('#stats-unit').selectOption('month');
  await expect(page).toHaveURL(/#.*range=thisYear/);
  await expect(page).toHaveURL(/unit=month/);
  await page.reload();
  await expect(page.locator('#stats-range')).toHaveValue('thisYear');
  await expect(page.locator('#stats-unit')).toHaveValue('month');

  await page.locator('#stats-range').selectOption('custom');
  await page.locator('#stats-from').fill('2026-01-01');
  await page.locator('#stats-to').fill('2026-02-28');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page).toHaveURL(/from=2026-01-01&to=2026-02-28/);
  await expect(page.getByTestId('stats-period')).toBeVisible();
  await tab(page, 'home');
  await page.waitForURL((url) => url.pathname === '/');
  await page.goBack();
  await expect(page.locator('#stats-range')).toHaveValue('custom');
  await expect(page.locator('#stats-from')).toHaveValue('2026-01-01');
  await expect(page.locator('#stats-to')).toHaveValue('2026-02-28');
});

test('S08: the month shown survives a reload; the current month keeps a plain address', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await tab(page, 'budget');
  const shown = await page.getByTestId('month').textContent();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page).toHaveURL(/#month=\d{4}-\d{2}/);
  const next = await page.getByTestId('month').textContent();
  expect(next).not.toBe(shown);
  await page.reload();
  await expect(page.getByTestId('month')).toHaveText(next!);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByTestId('month')).toHaveText(shown!);
  await expect(page).not.toHaveURL(/month=/);
});

test('a malformed dashboard address falls back to the defaults', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await page.goto('/more/statistics/#range=lastDecade&unit=hour&currency=sar');
  await expect(page.locator('#stats-range')).toHaveValue('thisMonth');
  await expect(page.locator('#stats-unit')).toHaveValue('day');
  await page.goto('/more/statistics/#range=custom&from=2026-02-30&to=2026-03-01');
  await expect(page.locator('#stats-range')).toHaveValue('thisMonth');
  await expect(page.locator('#stats-from')).toHaveCount(0);
});
