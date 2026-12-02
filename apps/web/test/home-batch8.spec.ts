import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type MessageKey } from '@expense-planner/ui';
import { expect, onboard, pickCategory, tab, test } from './fixtures.ts';
import { addEntry, more, toArabic } from './routes.ts';

// Batch 8: EP-056 "Coming up" on Home and EP-053 Customize Home. The clock is fixed at Wednesday
// 4 Nov 2026, 10:00 in Riyadh, as in the S20 specs, so today's 09:00 date is waiting.

test.use({ timezoneId: 'Asia/Riyadh' });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00+03:00') });
});

async function addRule(page: Page, title: string, amount: string, start: string) {
  await more(page, 'recurring');
  await page.getByRole('link', { name: 'Add recurring rule' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, 'Groceries', 'rule-category');
  await page.getByRole('radio', { name: 'Monthly' }).click();
  await page.getByLabel('Start date').fill(start);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('rule-detail')).toBeVisible();
}

async function addDebt(page: Page, name: string, amount: string, due: string) {
  await more(page, 'debts');
  await page.getByRole('link', { name: 'Add a debt' }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Amount').fill(amount);
  await page.locator('#debt-due').fill(due);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('debt-outstanding')).toBeVisible();
}

/** A wallet, one expense, a waiting rule, a rule in three days and an overdue debt. */
async function seed(page: Page) {
  await onboard(page, { opening: '1000' });
  await addEntry(page, '40', 'Groceries');
  await addRule(page, 'Internet', '120', '2026-11-04');
  await addRule(page, 'Gym', '90', '2026-11-07');
  await addDebt(page, 'Khalid', '250', '2026-11-02');
  // Catch-up runs when the app opens (EP-018 D8): today's 09:00 date then waits for the user.
  await page.reload();
}

async function home(page: Page) {
  await tab(page, 'home');
  await expect(page.getByTestId('home-recent')).toBeVisible();
}

/** What each child of the Home columns is: its test id, or its first class name. */
const sectionOrder = (page: Page) =>
  page
    .locator('.home-column > *')
    .evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid') ?? el.classList[0] ?? el.tagName),
    );

test('Coming up lists overdue first, links each row, and changes no figure (EP-056)', async ({
  page,
}) => {
  await seed(page);
  await home(page);
  const card = page.getByTestId('widget-commitments');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('commitments-note')).toHaveText(
    'Expected, not yet in your balance',
  );
  const rows = card.getByTestId('commitment-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute('data-kind', 'debt');
  await expect(rows.nth(0)).toContainText('Khalid');
  await expect(rows.nth(0)).toContainText('Overdue');
  await expect(rows.nth(0)).toContainText('250.00');
  await expect(rows.nth(1)).toHaveAttribute('data-kind', 'waiting');
  await expect(rows.nth(1)).toContainText('Internet');
  await expect(rows.nth(1)).toContainText('Today');
  await expect(rows.nth(2)).toHaveAttribute('data-kind', 'scheduled');
  await expect(rows.nth(2)).toContainText('Gym');
  // Expected amounts are never actual: the expenses figure is still the one expense.
  await expect(page.getByTestId('tile-expense')).toContainText('40.00');
  await expect(card.getByTestId('commitments-all')).toHaveText('See all (3)');
  // A waiting row opens its confirmation, a debt row its debt, See all the Upcoming tab.
  await rows.nth(1).getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Confirm recurring entry' })).toBeVisible();
  await home(page);
  await page.getByTestId('commitment-row').nth(0).getByRole('link').click();
  await expect(page.locator('[data-screen-id="S15"]')).toBeVisible();
  await home(page);
  await page.getByTestId('commitments-all').click();
  await expect(page.getByTestId('upcoming')).toBeVisible();
});

test('Customize Home hides, moves and restores sections, and sets the period it opens with', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page);
  await home(page);
  // Phones read Coming up right after the quick actions (D3).
  const order = await sectionOrder(page);
  const at = (id: string) => order.indexOf(id);
  expect(at('quick-actions')).toBeGreaterThan(-1);
  expect(at('widget-commitments')).toBe(at('quick-actions') + 1);
  expect(at('home-wallets')).toBe(at('widget-commitments') + 1);
  await page.getByTestId('customize-home').click();
  const panel = page.getByTestId('customize-panel');
  await expect(panel.getByTestId('customize-form-factor')).toContainText('phones');
  await expect(panel.getByTestId('customize-restore')).toBeDisabled();
  // The switch shows the saved value, so it changes once the save is read back.
  await panel.getByRole('switch', { name: 'Show Coming up' }).click();
  await expect(panel.getByRole('switch', { name: 'Show Coming up' })).not.toBeChecked();
  await panel.getByRole('button', { name: 'Move Recent transactions up' }).click();
  await expect(panel.locator('.customize-row').nth(4)).toHaveAttribute('data-section', 'recent');
  await panel.getByRole('radio', { name: 'This week' }).click();
  await expect(panel.getByRole('radio', { name: 'This week' })).toBeChecked();
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('widget-commitments')).toHaveCount(0);
  // The choices survive a reload, offline storage only (no network is used by the app).
  await page.reload();
  await home(page);
  await expect(page.getByTestId('widget-commitments')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'This week' })).toBeChecked();
  await expect(page.getByTestId('period')).toContainText('Nov 1');
  // A visit can still choose another period.
  await page.getByRole('radio', { name: 'This month' }).click();
  await expect(page.getByTestId('period')).toContainText('Nov 30');
  await page.getByTestId('customize-home').click();
  await page.getByTestId('customize-restore').click();
  await expect(page.getByTestId('customize-restore')).toBeDisabled();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('widget-commitments')).toBeVisible();
});

test('desktop keeps its own choices and two columns; a move stays in its column (D3)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seed(page);
  await home(page);
  const side = page.locator('.span-5.home-column');
  await expect(side.locator('> *').first()).toHaveAttribute('data-testid', 'widget-commitments');
  await page.getByTestId('customize-home').click();
  const panel = page.getByTestId('customize-panel');
  await expect(panel.getByTestId('customize-form-factor')).toContainText('wide screens');
  await expect(panel.getByText('Main column')).toBeVisible();
  await expect(panel.getByText('Side column')).toBeVisible();
  // Coming up is first in its column: it cannot move up into the main column.
  await expect(panel.getByRole('button', { name: 'Move Coming up up' })).toBeDisabled();
  await panel.getByRole('button', { name: 'Move Coming up down' }).click();
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(side.locator('> *').first()).toHaveAttribute('data-testid', 'home-recent');
  await expect(side.getByTestId('widget-commitments')).toBeVisible();
  // The phone set is untouched.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('widget-commitments')).toBeVisible();
  await expect(page.locator('.span-12.home-column')).toBeVisible();
  const order = await sectionOrder(page);
  expect(order.indexOf('widget-commitments')).toBeLessThan(order.indexOf('home-recent'));
});

for (const language of ['en', 'ar'] as const) {
  const t = (key: MessageKey, params: Record<string, string> = {}) =>
    translate(language, key, params);
  test(`Coming up and Customize Home pass axe and fit 320 px at 200% text (${language})`, async ({
    page,
  }) => {
    // A long seed and Home loaded at two widths, each with its own preferences.
    test.setTimeout(90_000);
    await seed(page);
    if (language === 'ar') await toArabic(page);
    await home(page);
    await expect(page.getByTestId('widget-commitments')).toContainText(t('home.commitments'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const home1 = await new AxeBuilder({ page }).include('[data-screen-id="S02"]').analyze();
    expect(home1.violations).toEqual([]);
    await page.getByTestId('customize-home').click();
    await expect(page.getByTestId('customize-panel')).toBeVisible();
    const sheet = await new AxeBuilder({ page }).include('dialog[open]').analyze();
    expect(sheet.violations).toEqual([]);
    await page.getByRole('button', { name: t('home.customize.done') }).click();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await home(page);
      await page.getByTestId('customize-home').click();
      const sideways = await page.evaluate(() => {
        const root = document.documentElement;
        const panel = document.querySelector<HTMLElement>('[data-testid="customize-panel"]');
        const out: string[] = [];
        if (root.scrollWidth > root.clientWidth) out.push('page');
        if (panel && panel.scrollWidth > panel.clientWidth + 1) out.push('panel');
        return out;
      });
      expect(sideways, `${language} at ${width} px`).toEqual([]);
      await page.getByRole('button', { name: t('home.customize.done') }).click();
    }
  });
}
