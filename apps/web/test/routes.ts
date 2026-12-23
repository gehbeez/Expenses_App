import type { Page } from '@playwright/test';
import { expect, tab, pickCategory } from './fixtures.ts';

export { tab };

// Every screen reachable in-app, shared by layout.spec (EP-069) and a11y.spec (EP-025).
// Navigation stays in-app, as Playwright WebKit here loses storage on a full page load.

export interface Route {
  name: string;
  /** The screen id it shows, when the name is not one (an S16 sub-page). */
  screen?: string;
  open(page: Page): Promise<void>;
}

/** Waits until the route's screen is on display and has finished loading. */
export async function show(page: Page, route: Route): Promise<void> {
  // WebKit allows 100 history.pushState calls per 10 seconds, far above human speed.
  if (page.context().browser()?.browserType().name() === 'webkit') await page.waitForTimeout(350);
  await route.open(page);
  const screen =
    route.name === 'More'
      ? page.locator('a[data-more]').first()
      : page.locator(`[data-screen-id="${route.screen ?? route.name}"]`);
  await expect(screen).toBeVisible();
  await expect(page.locator('main [role="status"]')).toHaveCount(0);
}

export async function more(page: Page, path: string): Promise<void> {
  // Transactions is a tab now (R4); its route stays under /more.
  if (path === 'transactions') {
    await tab(page, 'transactions');
    return;
  }
  await tab(page, 'more');
  await page.locator(`a[data-more][href^="/more/${path}"]`).click();
}

export const ROUTES: Route[] = [
  { name: 'S02', open: (page) => tab(page, 'home') },
  { name: 'S03', open: (page) => more(page, 'transactions') },
  { name: 'S04', open: (page) => tab(page, 'add') },
  { name: 'S06', open: (page) => tab(page, 'wallets') },
  {
    name: 'S07',
    open: async (page) => {
      await tab(page, 'wallets');
      await page.locator('.wallet-tile').first().click();
    },
  },
  {
    name: 'S05',
    open: async (page) => {
      await more(page, 'transactions');
      await page.getByTestId('history-row').first().getByRole('link').click();
    },
  },
  { name: 'S08', open: (page) => tab(page, 'budget') },
  {
    name: 'S09',
    open: async (page) => {
      await tab(page, 'budget');
      await page.locator('a[href^="/budget/edit"]').first().click();
    },
  },
  {
    name: 'S08 member budget',
    screen: 'S08',
    open: async (page) => {
      await tab(page, 'budget');
      await page.locator('a[href^="/budget/member"]').first().click();
      await expect(page.locator('#member-person')).toBeVisible();
    },
  },
  {
    name: 'S13',
    open: async (page) => {
      await more(page, 'templates');
      await page.locator('a[href^="/template"]').first().click();
    },
  },
  { name: 'S10', open: (page) => more(page, 'statistics') },
  { name: 'S11', open: (page) => more(page, 'categories') },
  { name: 'S12', open: (page) => more(page, 'templates') },
  { name: 'S20', open: (page) => more(page, 'recurring') },
  {
    name: 'S20 calendar',
    screen: 'S20',
    open: async (page) => {
      await more(page, 'recurring');
      await page.locator('[role="tab"][data-tab="calendar"]').click();
      await expect(page.getByTestId('calendar')).toBeVisible();
      // Tab order starts from the screen again, not from the tab just clicked.
      await page.locator('#screen-title').click();
    },
  },
  { name: 'S15', open: (page) => more(page, 'debts') },
  { name: 'S21', open: (page) => more(page, 'debt-overview') },
  { name: 'S14', open: (page) => more(page, 'people') },
  { name: 'S22', open: (page) => more(page, 'family') },
  { name: 'S28', open: (page) => more(page, 'goals') },
  { name: 'S33', open: (page) => more(page, 'assets') },
  { name: 'S23', open: (page) => more(page, 'asset-overview') },
  { name: 'S34', open: (page) => more(page, 'investments') },
  { name: 'S24', open: (page) => more(page, 'investment-overview') },
  { name: 'S27', open: (page) => more(page, 'net-worth') },
  { name: 'S29', open: (page) => more(page, 'events') },
  { name: 'S25', open: (page) => more(page, 'event-overview') },
  { name: 'S30', open: (page) => more(page, 'tags') },
  { name: 'S31', open: (page) => more(page, 'merchants') },
  { name: 'S32', open: (page) => more(page, 'products') },
  { name: 'S26', open: (page) => more(page, 'price-overview') },
  { name: 'S16', open: (page) => more(page, 'settings') },
  ...(['lock', 'reminders', 'csv', 'backup', 'storage', 'privacy', 'reset'] as const).map(
    (sub) => ({
      name: `S16 ${sub}`,
      screen: 'S16',
      open: async (page: Page) => {
        await more(page, 'settings');
        await page.getByTestId(`settings-${sub}`).click();
        await expect(page.locator('[data-screen-id="S16"] .back-link')).toBeVisible();
      },
    }),
  ),
  { name: 'S17', open: (page) => more(page, 'sync') },
  { name: 'More', open: (page) => tab(page, 'more') },
];

export async function addEntry(page: Page, amount: string, category: string, income = false) {
  await tab(page, 'add');
  if (income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, category);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

export async function toArabic(page: Page): Promise<void> {
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
}
