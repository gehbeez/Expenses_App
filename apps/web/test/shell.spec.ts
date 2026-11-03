import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { COLORS, MORE_ITEMS, TABS } from '@expense-planner/ui';
import { expect, test } from './fixtures.ts';

// EP-004 done-when on web: Arabic and English layouts work. Screen IDs per AGENTS.md.

const NARROW = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 800 };
const TAB_IDS = TABS.map((t) => t.id);

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element not visible');
  return b;
}

async function tabCentres(page: Page): Promise<number[]> {
  const centres: number[] = [];
  for (const id of TAB_IDS) {
    const b = await box(page.locator(`[data-tab="${id}"]`));
    centres.push(b.x + b.width / 2);
  }
  return centres;
}

async function switchToArabic(page: Page) {
  await page.goto('/more/');
  await page.getByRole('button', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
}

/**
 * Switches to Arabic on More, then opens a tab with the in-app link (client-side, no
 * reload). Playwright's WebKit here does not keep localStorage, so tests that need Arabic
 * on another screen must not depend on a saved preference; the reload and preload tests
 * cover persistence where the engine allows it.
 */
async function openTabInArabic(page: Page, tab: (typeof TAB_IDS)[number]) {
  await switchToArabic(page);
  await page.locator(`[data-tab="${tab}"]`).click();
  await expect(page.locator('[data-tab="' + tab + '"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
}

/** Screen x of the first and last character of an element's text. */
async function textEnds(locator: Locator): Promise<{ first: number; last: number; text: string }> {
  return locator.evaluate((el) => {
    const node = el.firstChild as Text;
    const rect = (i: number) => {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      return range.getBoundingClientRect().x;
    };
    return { first: rect(0), last: rect(node.length - 1), text: node.data };
  });
}

test.describe('English (default, LTR)', () => {
  test('opens in English left-to-right with the bottom bar in logical order', async ({ page }) => {
    await page.setViewportSize(NARROW);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add transaction' })).toBeVisible();

    const xs = await tabCentres(page);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    const nav = await box(page.getByRole('navigation'));
    const heading = await box(page.getByRole('heading', { level: 1 }));
    expect(nav.y).toBeGreaterThan(heading.y);
    expect(nav.y + nav.height).toBeCloseTo(NARROW.height, 0);
  });

  test('shows a sidebar at the start edge on wide screens', async ({ page }) => {
    await page.setViewportSize(WIDE);
    await page.goto('/');
    const nav = await box(page.getByRole('navigation'));
    const main = await box(page.locator('main'));
    expect(nav.x).toBe(0);
    expect(nav.x + nav.width).toBeLessThanOrEqual(main.x + 1);
    const home = await box(page.locator('[data-tab="home"]'));
    const wallets = await box(page.locator('[data-tab="wallets"]'));
    expect(wallets.y).toBeGreaterThan(home.y);
  });

  test('renders amounts with the minus before the currency and digits in order', async ({
    page,
  }) => {
    await page.goto('/');
    const expense = page.getByTestId('amount').nth(1);
    await expect(expense).toHaveText('-SAR 87.25');
    const minus = await box(expense.locator('[data-part="number"]').first());
    const currency = await box(expense.locator('[data-part="currency"]'));
    const number = expense.locator('[data-part="number"]').nth(1);
    expect(minus.x).toBeLessThan(currency.x);
    expect(currency.x).toBeLessThan((await box(number)).x);
    const ends = await textEnds(number);
    expect(ends.text).toBe('87.25');
    expect(ends.first).toBeLessThan(ends.last);
    await expect(page.locator('.amount-expense .amount-kind').first()).toHaveText('Expense');
  });
});

test.describe('Arabic (RTL)', () => {
  test('switches in place and mirrors the bar', async ({ page }) => {
    await page.setViewportSize(NARROW);
    await switchToArabic(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('navigation', { name: 'التنقل الرئيسي' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'إضافة معاملة' })).toBeVisible();
    const xs = await tabCentres(page);
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
  });

  test('keeps the choice across navigation and reload', async ({ page, browserName }) => {
    test.skip(
      browserName === 'webkit',
      'Playwright WebKit here drops localStorage between navigations; Safari is checked manually (ADR-010).',
    );
    await page.setViewportSize(NARROW);
    await switchToArabic(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('الرئيسية');
    const xs = await tabCentres(page);
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
  });

  test('applies the saved direction before the app script runs', async ({ page }) => {
    // App scripts blocked: only the inline preload script can set the direction.
    await page.addInitScript(() => window.localStorage.setItem('ep.language', 'ar'));
    await page.route('**/_next/static/**/*.js', (route) => route.abort());
    await page.goto('/wallets/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  });

  test('shows the sidebar at the right on wide screens', async ({ page }) => {
    await page.setViewportSize(WIDE);
    await openTabInArabic(page, 'home');
    const nav = await box(page.getByRole('navigation'));
    const main = await box(page.locator('main'));
    expect(nav.x + nav.width).toBeCloseTo(WIDE.width, 0);
    expect(main.x + main.width).toBeLessThanOrEqual(nav.x + 1);
  });

  test('renders amounts with Western digits, LTR number and the currency on the left', async ({
    page,
  }) => {
    await openTabInArabic(page, 'home');
    const expense = page.getByTestId('amount').nth(1);
    await expect(expense).toHaveText('-87.25 ر.س.');
    const number = expense.locator('[data-part="number"]');
    const currency = await box(expense.locator('[data-part="currency"]'));
    expect(currency.x).toBeLessThan((await box(number)).x);
    const ends = await textEnds(number);
    expect(ends.text).toBe('-87.25');
    expect(ends.first).toBeLessThan(ends.last);
    await expect(page.locator('.amount-expense .amount-kind').first()).toHaveText('مصروف');
  });

  test('switches back to English', async ({ page }) => {
    await switchToArabic(page);
    await page.getByRole('button', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('More');
  });
});

test.describe('navigation and accessibility', () => {
  test('every route shows its screen ID', async ({ page }) => {
    const routes = [
      ...TABS.filter((t) => t.screen).map((t) => [t.path, t.screen] as const),
      ...MORE_ITEMS.map((m) => [m.path, m.screen] as const),
    ];
    for (const [path, screen] of routes) {
      await page.goto(path === '/' ? '/' : `${path}/`);
      await expect(page.locator(`[data-screen-id="${screen}"]`), path).toBeVisible();
    }
  });

  test('marks the current tab and reaches every tab by keyboard', async ({ page, browserName }) => {
    await page.goto('/budget/');
    await expect(page.locator('[data-tab="budget"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-tab="home"]')).not.toHaveAttribute('aria-current', 'page');

    // WebKit skips links on Tab unless the OS setting is on; Playwright enables it there
    // with Alt+Tab semantics, so use the platform's link-focus key.
    const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await page.keyboard.press(key);
    await expect(page.locator('.skip-link')).toBeFocused();
    for (const id of TAB_IDS) {
      await page.keyboard.press(key);
      await expect(page.locator(`[data-tab="${id}"]`)).toBeFocused();
    }
  });

  test('uses dark tokens when the device prefers dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const hex = COLORS.dark.background;
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
    expect(background).toBe(`rgb(${rgb})`);
  });

  for (const scheme of ['light', 'dark'] as const) {
    for (const language of ['en', 'ar'] as const) {
      test(`has no axe violations (${language}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        for (const tab of ['home', 'more'] as const) {
          if (language === 'ar') await openTabInArabic(page, tab);
          else await page.goto(tab === 'home' ? '/' : '/more/');
          await expect(page.locator('html')).toHaveAttribute('lang', language);
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze();
          expect(
            results.violations,
            `${tab}: ${JSON.stringify(results.violations, null, 1)}`,
          ).toEqual([]);
        }
      });
    }
  }
});
