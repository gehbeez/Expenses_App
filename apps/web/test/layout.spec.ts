import type { Page } from '@playwright/test';
import { expect, onboard, test } from './fixtures.ts';

// EP-069: layout guards. Axe does not catch these: on 2026-11-05 it reported nothing while
// amounts overflowed and a selected option looked unselected. Navigation stays in-app, as
// Playwright WebKit here loses storage on a full page load.

// A stuck click should fail fast and say so.
test.use({ actionTimeout: 10_000 });

// EP-072 adds 600, 768, 1440 and 1920 px: tablet and desktop widths stay usable.
const WIDTHS = [320, 375, 400, 600, 768, 800, 1024, 1280, 1440, 1920];
const LANGUAGES = ['en', 'ar'] as const;
const ID_PATTERN = /\bS\d\d\b|\bEP-\d+/;

interface Route {
  name: string;
  open(page: Page): Promise<void>;
}

/** Waits until the route's screen is on display and has finished loading. */
async function show(page: Page, route: Route): Promise<void> {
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

const tab = (page: Page, id: 'home' | 'budget' | 'add' | 'wallets' | 'more') =>
  page.locator(`[data-tab="${id}"]`).click();

async function more(page: Page, path: string): Promise<void> {
  await tab(page, 'more');
  await page.locator(`a.menu-link[href^="/more/${path}"]`).click();
}

const ROUTES: Route[] = [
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
  { name: 'S16', open: (page) => more(page, 'settings') },
  { name: 'S17', open: (page) => more(page, 'sync') },
  { name: 'More', open: (page) => tab(page, 'more') },
];

async function addWallet(
  page: Page,
  name: string,
  currency: string,
  opening: string,
  type = 'cash',
) {
  await tab(page, 'wallets');
  await page.locator('a[href^="/wallets/new"]').first().click();
  await page.locator('#wallet-name').fill(name);
  await page.getByLabel('Type').selectOption(type);
  await page.locator('#wallet-currency').selectOption(currency);
  await page.locator('#wallet-opening').fill(opening);
  await page.locator('[data-screen-id="S07"] button[type="submit"]').click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function addEntry(page: Page, amount: string, category: string, income = false) {
  await tab(page, 'add');
  if (income) await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: category });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

/** Large amounts, positive and negative, in currencies with 2, 3 and 0 decimals. */
async function seedLargeAmounts(page: Page): Promise<void> {
  await onboard(page, { opening: '-99999999999.99' });
  await addWallet(page, 'Dinar', 'KWD', '-9999999999.999');
  await addWallet(page, 'Yen', 'JPY', '9999999999999');
  await addWallet(page, 'Card', 'SAR', '-99999999999.99', 'credit');
  await addEntry(page, '99999999999.99', 'Salary', true);
  await addEntry(page, '99999999999.99', 'Groceries');
}

async function toArabic(page: Page): Promise<void> {
  await tab(page, 'more');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
}

/** Amounts outside their container, and how far the page scrolls sideways. */
const layoutProblems = (page: Page) =>
  page.evaluate(() => {
    const clipped: string[] = [];
    for (const value of document.querySelectorAll('.amount-value')) {
      const box = value.closest('.card, .wallet-card, .fact, .tile');
      if (!box) continue;
      const a = value.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (a.right > b.right + 0.5 || a.left < b.left - 0.5) clipped.push(value.textContent ?? '');
    }
    // A long amount must not squeeze the wallet name away.
    for (const name of document.querySelectorAll('.wallet-name')) {
      if (name.getBoundingClientRect().width < 60) clipped.push(`name: ${name.textContent}`);
    }
    // Controls are at least 24 by 24 px (WCAG 2.5.8; EP-072). Links inside text are exempt.
    const small: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'main button, main select, main input:not([type="hidden"]), main summary, main a[class]',
    );
    for (const control of controls) {
      // A checkbox or radio inside its label is pressed through the whole label.
      const target =
        control instanceof HTMLInputElement && ['checkbox', 'radio'].includes(control.type)
          ? (control.closest('label') ?? control)
          : control;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.width < 24 || r.height < 24) {
        small.push(`${control.tagName} ${control.textContent?.trim().slice(0, 30) ?? ''}`);
      }
    }
    const root = document.documentElement;
    return { clipped, small, sideways: root.scrollWidth - root.clientWidth };
  });

for (const language of LANGUAGES) {
  test(`D1, D3: amounts fit and pages never scroll sideways (${language})`, async ({ page }) => {
    test.setTimeout(600_000);
    await seedLargeAmounts(page);
    if (language === 'ar') await toArabic(page);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ROUTES) {
        await show(page, route);
        expect(await layoutProblems(page), `${route.name} at ${width} px`).toEqual({
          clipped: [],
          small: [],
          sideways: 0,
        });
      }
    }
  });

  test(`D6: no screen or backlog id is shown (${language})`, async ({ page }) => {
    await onboard(page, { opening: '100' });
    await addEntry(page, '10', 'Groceries');
    if (language === 'ar') await toArabic(page);
    for (const route of ROUTES) {
      await show(page, route);
      expect(await page.locator('main').innerText(), route.name).not.toMatch(ID_PATTERN);
    }
  });
}

// The largest amount the app can hold. S10 is left out: its monthly average exceeds the safe
// integer range at this size (defect D7, a calculation fix tracked in EP-049).
test('D1: the largest supported amounts fit at the narrowest width', async ({ page }) => {
  await onboard(page, { opening: '-90071992547409.91' });
  await addWallet(page, 'Dinar', 'KWD', '-9007199254740.991');
  await addWallet(page, 'Yen', 'JPY', '9007199254740991');
  await addEntry(page, '90071992547409.91', 'Salary', true);
  await page.setViewportSize({ width: 320, height: 900 });
  for (const route of ROUTES.filter((r) => ['S02', 'S03', 'S05', 'S06', 'S07'].includes(r.name))) {
    await show(page, route);
    expect(await layoutProblems(page), route.name).toEqual({ clipped: [], small: [], sideways: 0 });
  }
});

const colours = (page: Page, name: string) =>
  page.getByRole('radio', { name, exact: true }).evaluate((el) => {
    const style = getComputedStyle(el);
    return `${style.backgroundColor}|${style.color}|${style.fontWeight}`;
  });

test('D2: the selected option looks different from the others (S01)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
  expect(await colours(page, 'English')).not.toBe(await colours(page, 'العربية'));
});

test('D2: the selected option looks different, beyond colour (S04, S11, S13)', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await tab(page, 'add');
  expect(await colours(page, 'Expense')).not.toBe(await colours(page, 'Income'));
  const mark = await page
    .getByRole('radio', { name: 'Expense', exact: true })
    .evaluate((el) => getComputedStyle(el, '::before').content);
  expect(mark).toContain('✓');
  await page.getByRole('radio', { name: 'Income', exact: true }).click();
  expect(await colours(page, 'Income')).not.toBe(await colours(page, 'Expense'));

  await more(page, 'categories');
  const kinds = page.locator('[data-screen-id="S11"] .segment');
  const styleOf = (i: number) =>
    kinds.nth(i).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await styleOf(0)).not.toBe(await styleOf(1));

  await more(page, 'templates');
  await page.locator('a[href^="/template"]').first().click();
  expect(await colours(page, 'Expense')).not.toBe(await colours(page, 'Income'));
});

test('D2: focused, disabled and error states are visibly distinct', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await addEntry(page, '10', 'Groceries');
  await page.getByRole('link', { name: 'Edit' }).click();
  const transfer = page.getByRole('radio', { name: 'Transfer', exact: true });
  await expect(transfer).toBeDisabled();
  expect(await transfer.evaluate((el) => getComputedStyle(el).borderStyle)).toBe('dashed');

  await tab(page, 'add');
  await expect(page.getByLabel('Amount')).toHaveValue('');
  const income = page.getByRole('radio', { name: 'Income', exact: true });
  await income.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const outline = await page.evaluate(() => {
    const active = document.activeElement;
    return active ? getComputedStyle(active).outlineStyle : 'none';
  });
  expect(outline).toBe('solid');

  const amount = page.getByLabel('Amount');
  const before = await amount.evaluate((el) => getComputedStyle(el).borderColor);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  expect(await amount.evaluate((el) => getComputedStyle(el).borderColor)).not.toBe(before);
  await expect(page.locator('main [role="alert"]').first()).toBeVisible();
});

test('D4: links use the token colour, and controls meet the touch target', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await addEntry(page, '10', 'Groceries');
  await page.setViewportSize({ width: 400, height: 900 });
  for (const route of ROUTES) {
    await show(page, route);
    const problems = await page.evaluate(() => {
      const found: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('main a, main button')) {
        if (!el.offsetParent) continue;
        const name = el.textContent?.trim().slice(0, 30) ?? '';
        const height = el.getBoundingClientRect().height;
        // Links inside a sentence are exempt, as WCAG 2.5.8 allows.
        const inSentence =
          el.tagName === 'A' &&
          el.parentElement?.tagName === 'P' &&
          el.parentElement.childNodes.length > 1;
        if (height < 44 && !inSentence) found.push(`${name}: ${Math.round(height)} px tall`);
        if (getComputedStyle(el).color === 'rgb(0, 0, 238)') found.push(`${name}: browser blue`);
      }
      return found;
    });
    expect(problems, route.name).toEqual([]);
  }
});

test('Keyboard: every control on More and S04 is reachable with visible focus', async ({
  page,
  browserName,
}) => {
  // Safari-family browsers skip links on Tab unless the user changes a setting.
  test.skip(browserName === 'webkit', 'WebKit tabs through form controls only by default');
  await onboard(page, { opening: '100' });
  for (const open of [() => tab(page, 'more'), () => tab(page, 'add')]) {
    await open();
    await page.locator('main').evaluate((el) => (el as HTMLElement).focus());
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const active = document.activeElement;
        return active ? getComputedStyle(active).outlineStyle : 'none';
      });
      expect(focus).toBe('solid');
    }
  }
});

// Baselines change only in a PR that says why (ADR-035). Chromium only: fonts differ per engine.
test('Visual regression: key screens match their baselines', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Baselines are kept for one engine');
  await onboard(page, { opening: '1000' });
  await page.setViewportSize({ width: 400, height: 900 });
  for (const name of ['S06', 'S11', 'More']) {
    const route = ROUTES.find((r) => r.name === name);
    if (!route) throw new Error(name);
    await show(page, route);
    await expect(page).toHaveScreenshot(`${name}-400.png`, { maxDiffPixelRatio: 0.01 });
  }
  await tab(page, 'add');
  await expect(page).toHaveScreenshot('S04-400.png', {
    maxDiffPixelRatio: 0.01,
    mask: [page.locator('input[type="datetime-local"]')],
  });
});
