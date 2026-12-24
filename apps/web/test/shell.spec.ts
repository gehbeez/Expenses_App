import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { COLORS, MESSAGES, MORE_GROUPS, MORE_ITEMS, TABS } from '@expense-planner/ui';
import { expect, onboard, test } from './fixtures.ts';

// EP-004 shell after S01 (EP-008): Arabic and English layouts, navigation, themes. Tests move
// with in-app links: Playwright's WebKit here drops localStorage between navigations, so a
// full page load would show onboarding again there.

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

async function openTab(page: Page, tab: (typeof TAB_IDS)[number]) {
  await page.locator(`[data-tab="${tab}"]`).click();
  await expect(page.locator(`[data-tab="${tab}"]`)).toHaveAttribute('aria-current', 'page');
}

/** The language choice is in S16 Settings, under More (EP-024). */
async function switchToArabic(page: Page) {
  await openTab(page, 'more');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
}

test.describe('English (default, LTR)', () => {
  test('lands on Home with the bottom bar in logical order', async ({ page }) => {
    await page.setViewportSize(NARROW);
    await onboard(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add transaction' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Getting started' })).toBeVisible();

    const xs = await tabCentres(page);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    const nav = await box(page.getByRole('navigation'));
    const heading = await box(page.getByRole('heading', { level: 1 }));
    expect(nav.y).toBeGreaterThan(heading.y);
    expect(nav.y + nav.height).toBeCloseTo(NARROW.height, 0);
  });

  test('shows a sidebar at the start edge on wide screens', async ({ page }) => {
    await page.setViewportSize(WIDE);
    await onboard(page);
    const nav = await box(page.getByRole('navigation'));
    const main = await box(page.locator('main'));
    expect(nav.x).toBe(0);
    expect(nav.x + nav.width).toBeLessThanOrEqual(main.x + 1);
    const home = await box(page.locator('[data-tab="home"]'));
    const budget = await box(page.locator('[data-tab="budget"]'));
    expect(budget.y).toBeGreaterThan(home.y);
  });
});

test.describe('Arabic (RTL)', () => {
  test('switches in place, mirrors the bar and keeps the Home content', async ({ page }) => {
    await page.setViewportSize(NARROW);
    await onboard(page, { name: 'Sara' });
    await switchToArabic(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('navigation', { name: 'التنقل الرئيسي' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'إضافة معاملة' })).toBeVisible();
    const xs = await tabCentres(page);
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
    // AT-09: the profile survives the switch.
    await openTab(page, 'home');
    await expect(page.getByText('مرحبًا، Sara')).toBeVisible();
  });

  test('keeps the choice across navigation and reload', async ({ page, browserName }) => {
    test.skip(
      browserName === 'webkit',
      'Playwright WebKit here drops localStorage between navigations; Safari is checked manually (ADR-010).',
    );
    await page.setViewportSize(NARROW);
    await onboard(page);
    await switchToArabic(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('الرئيسية');
    const xs = await tabCentres(page);
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
  });

  test('applies the saved direction before the app script runs', async ({ page, browserName }) => {
    // App scripts blocked: only the inline preload script can set the direction.
    await page.addInitScript(() => window.localStorage.setItem('ep.language', 'ar'));
    if (browserName === 'webkit') {
      // Playwright WebKit here can lose that value before the page's own scripts run (a probe
      // read it back, then saw null, in 9 of 60 runs), so WebKit reads a stubbed value.
      await page.addInitScript(() => {
        Storage.prototype.getItem = (key) => (key === 'ep.language' ? 'ar' : null);
      });
    }
    await page.route('**/_next/static/**/*.js', (route) => route.abort());
    await page.goto('/wallets/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  });

  test('shows the sidebar at the right on wide screens', async ({ page }) => {
    await page.setViewportSize(WIDE);
    await onboard(page);
    await switchToArabic(page);
    const nav = await box(page.getByRole('navigation'));
    const main = await box(page.locator('main'));
    expect(nav.x + nav.width).toBeCloseTo(WIDE.width, 0);
    expect(main.x + main.width).toBeLessThanOrEqual(nav.x + 1);
  });

  test('switches back to English', async ({ page }) => {
    await onboard(page);
    await switchToArabic(page);
    await page.getByRole('radio', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
  });

  test('titles the page in the current language on every screen', async ({ page }) => {
    await onboard(page);
    await expect(page).toHaveTitle('Expense Planner');
    await switchToArabic(page);
    await expect(page).toHaveTitle('مخطط المصروفات');
    await openTab(page, 'budget');
    await expect(page).toHaveTitle('مخطط المصروفات');
  });
});

test.describe('navigation and accessibility', () => {
  test('every destination shows its screen ID', async ({ page }) => {
    await onboard(page);
    for (const tab of TABS) {
      await openTab(page, tab.id);
      if (tab.screen) await expect(page.locator(`[data-screen-id="${tab.screen}"]`)).toBeVisible();
    }
    for (const item of MORE_ITEMS) {
      await openTab(page, 'more');
      await page.locator(`a[href^="${item.path}"]`).click();
      await expect(page.locator(`[data-screen-id="${item.screen}"]`), item.path).toBeVisible();
    }
  });

  test('More lists its destinations in named groups (F-19.11)', async ({ page }) => {
    await onboard(page);
    await openTab(page, 'more');
    for (const group of MORE_GROUPS) {
      const section = page.getByRole('region', { name: MESSAGES.en[group.titleKey] });
      await expect(section).toBeVisible();
      await expect(section.locator('a[data-more]')).toHaveCount(group.items.length);
      for (const item of group.items) {
        await expect(section.locator(`a[data-more="${item.screen}"]`)).toBeVisible();
      }
    }
  });

  test('marks the current tab and reaches every tab by keyboard', async ({ page, browserName }) => {
    await onboard(page);
    await openTab(page, 'budget');
    await expect(page.locator('[data-tab="home"]')).not.toHaveAttribute('aria-current', 'page');

    // WebKit moves to links on Tab only with Alt; start from the skip link.
    const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await page.locator('.skip-link').focus();
    await expect(page.locator('.skip-link')).toBeFocused();
    for (const id of TAB_IDS) {
      await page.keyboard.press(key);
      await expect(page.locator(`[data-tab="${id}"]`)).toBeFocused();
    }
  });

  test('uses dark tokens when the device prefers dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const hex = COLORS.dark.background;
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
    expect(background).toBe(`rgb(${rgb})`);
  });

  for (const scheme of ['light', 'dark'] as const) {
    for (const language of ['en', 'ar'] as const) {
      test(`has no axe violations on Home and More (${language}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await onboard(page, { language });
        for (const tab of ['home', 'more'] as const) {
          await openTab(page, tab);
          await expect(page.locator('html')).toHaveAttribute('lang', language);
          // Analyse the settled page: Next restores the title just after a screen change.
          await expect(page).toHaveTitle(/\S/);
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

// Batch 1: a tab label stays on one line and fits its tab, at large text and on narrow
// phones, instead of breaking inside a word ("الميزانيا / ت").
test('tab labels stay on one line at 100% and 200% text, 320 and 390 px', async ({ page }) => {
  await onboard(page);
  for (const language of ['en', 'ar'] as const) {
    if (language === 'ar') await switchToArabic(page);
    for (const size of ['100%', '200%']) {
      await page.evaluate((s) => {
        document.documentElement.style.fontSize = s;
      }, size);
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const labels = await page.locator('.nav-label').evaluateAll((els) =>
          els.map((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const link = el.closest('a')!.getBoundingClientRect();
            const text = range.getBoundingClientRect();
            return {
              text: el.textContent,
              lines: range.getClientRects().length,
              fits: text.left >= link.left - 1 && text.right <= link.right + 1,
              px: parseFloat(getComputedStyle(el).fontSize),
            };
          }),
        );
        for (const label of labels) {
          const where = `${label.text} (${language}, ${size}, ${width} px)`;
          expect(label.lines, `${where}: one line`).toBe(1);
          expect(label.fits, `${where}: inside its tab`).toBe(true);
          expect(label.px, `${where}: readable`).toBeGreaterThanOrEqual(9);
        }
      }
    }
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
  }
});
