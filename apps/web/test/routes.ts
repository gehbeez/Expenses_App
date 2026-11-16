import type { Page } from '@playwright/test';
import { expect, tab } from './fixtures.ts';

export { tab };

// Every screen reachable in-app, shared by layout.spec (EP-069) and a11y.spec (EP-025).
// Navigation stays in-app, as Playwright WebKit here loses storage on a full page load.

export interface Route {
  name: string;
  open(page: Page): Promise<void>;
}

/** Waits until the route's screen is on display and has finished loading. */
export async function show(page: Page, route: Route): Promise<void> {
  // WebKit allows 100 history.pushState calls per 10 seconds, far above human speed.
  if (page.context().browser()?.browserType().name() === 'webkit') await page.waitForTimeout(350);
  await route.open(page);
  const screen =
    route.name === 'More'
      ? page.locator('a.menu-link').first()
      : page.locator(`[data-screen-id="${route.name}"]`);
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
  await page.locator(`a.menu-link[href^="/more/${path}"]`).click();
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
      await page.locator('.wallet-card').first().click();
    },
  },
  {
    name: 'S05',
    open: async (page) => {
      await more(page, 'transactions');
      await page.locator('.history-label').first().click();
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
  { name: 'S15', open: (page) => more(page, 'debts') },
  { name: 'S14', open: (page) => more(page, 'people') },
  { name: 'S16', open: (page) => more(page, 'settings') },
  { name: 'S17', open: (page) => more(page, 'sync') },
  { name: 'More', open: (page) => tab(page, 'more') },
];

export async function addEntry(page: Page, amount: string, category: string, income = false) {
  await tab(page, 'add');
  if (income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: category });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

export async function toArabic(page: Page): Promise<void> {
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
}
