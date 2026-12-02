import type { Page } from '@playwright/test';
import { expect, onboard, tab, test } from './fixtures.ts';
import { addEntry, toArabic } from './routes.ts';

// Phase 2 PR 2C (EP-089, EP-092 part): the Premium Fintech Home. Every figure comes from the
// same reads as S06 and S03, so the checks compare Home with those screens.

const NBSP = '\u00a0';

async function addWallet(page: Page, name: string, type: string, opening: string) {
  await tab(page, 'wallets');
  await page.locator('a[href="/wallets/new/"]').click();
  await page.locator('#wallet-name').fill(name);
  await page.locator('#wallet-type').selectOption(type);
  await page.locator('#wallet-opening').fill(opening);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByTestId('balance')).toBeVisible();
}

/** Two wallets (one credit), income and four expenses in three categories. */
async function seed(page: Page) {
  await onboard(page, { opening: '1000' });
  await addWallet(page, 'Bank with a rather long wallet name', 'bank', '2500');
  await addWallet(page, 'Card', 'credit', '-300');
  await addEntry(page, '900', 'Salary', true);
  await addEntry(page, '40', 'Groceries');
  await addEntry(page, '60.50', 'Groceries');
  await addEntry(page, '25', 'Transport');
  await addEntry(page, '300', 'Housing & rent');
}

async function home(page: Page) {
  await tab(page, 'home');
  await expect(page.getByTestId('home-recent')).toBeVisible();
  await expect(page.getByTestId('home-wallets')).toBeVisible();
}

test('wallet cards show the S06 balances, and All wallets opens the full list (D1)', async ({
  page,
}) => {
  await seed(page);
  await home(page);
  const cards = page.getByTestId('home-wallets').locator('li');
  await expect(cards).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'All wallets (3)' })).toBeVisible();
  const onHome = new Map<string, string>();
  for (const card of await cards.all()) {
    onHome.set(
      (await card.getAttribute('data-wallet')) ?? '',
      ((await card.getByTestId('amount').textContent()) ?? '').trim(),
    );
  }
  // Cash: 1,000 + 900 - 425.50; the credit card shows what it owes (ADR-026).
  expect(onHome.get('Cash')).toBe(`SAR${NBSP}1,474.50`);
  await expect(cards.filter({ hasText: 'Card' })).toContainText('Amount owed');
  await page.getByRole('link', { name: 'All wallets (3)' }).click();
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  for (const [name, amount] of onHome) {
    await expect(page.locator(`.wallet-row[data-wallet="${name}"]`)).toContainText(amount);
  }
});

test('recent transactions are the first rows of the list See transactions opens (D2)', async ({
  page,
}) => {
  await seed(page);
  await home(page);
  const recent = page.getByTestId('recent-row');
  await expect(recent).toHaveCount(5);
  const titles = await recent.locator('.tx-item-title').allInnerTexts();
  const amounts = await recent.getByTestId('amount').allInnerTexts();
  await page.getByTestId('home-recent').getByRole('link', { name: 'See transactions' }).click();
  await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  const rows = page.getByTestId('history-row');
  await expect(rows).toHaveCount(5);
  expect(await rows.locator('.tx-item-title').allInnerTexts()).toEqual(titles);
  expect(await rows.getByTestId('amount').allInnerTexts()).toEqual(amounts);
  // A row opens its details.
  await tab(page, 'home');
  await recent.first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
});

test('the donut table equals the category totals, and a category opens its history', async ({
  page,
}) => {
  await seed(page);
  await home(page);
  const chart = page.getByTestId('categories');
  await expect(chart.locator('tr[data-slice="Housing & rent"]')).toContainText(`SAR${NBSP}300.00`);
  await expect(chart.locator('tr[data-slice="Groceries"]')).toContainText(`SAR${NBSP}100.50`);
  await expect(chart.locator('tr[data-slice="Transport"]')).toContainText(`SAR${NBSP}25.00`);
  // The ring's total is the period's expenses; one currency only.
  await expect(chart.locator('.donut-center')).toContainText(`SAR${NBSP}425.50`);
  await expect(page.getByTestId('tile-expense')).toContainText(`SAR${NBSP}425.50`);
  await expect(chart.getByTestId('amount').filter({ hasNotText: 'SAR' })).toHaveCount(0);
  const shares = await chart.locator('.donut-share').allInnerTexts();
  expect(shares.reduce((sum, s) => sum + Number.parseInt(s, 10), 0)).toBe(100);
  await chart.getByRole('link', { name: 'Groceries' }).click();
  await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  await expect(page.getByTestId('history-row')).toHaveCount(2);
});

test('quick actions open S04 with the type chosen, or the templates', async ({ page }) => {
  await onboard(page, { opening: '100' });
  await page.getByTestId('checklist').getByRole('button').click();
  for (const [action, radio] of [
    ['expense', 'Expense'],
    ['income', 'Income'],
    ['transfer', 'Transfer'],
  ] as const) {
    await tab(page, 'home');
    await page.locator(`.quick-action[data-action="${action}"]`).click();
    await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
    await expect(page.getByRole('radio', { name: radio, exact: true })).toBeChecked();
  }
  await tab(page, 'home');
  await page.locator('.quick-action[data-action="template"]').click();
  await expect(page.locator('[data-screen-id="S12"]')).toBeVisible();
});

test('on a 390 × 844 phone the hero, quick actions and the next section start are in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page);
  await home(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const navTop = await page.locator('nav.nav').evaluate((el) => el.getBoundingClientRect().top);
  const bottom = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => el.getBoundingClientRect().bottom);
  const top = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => el.getBoundingClientRect().top);
  expect(await bottom('.balance-card')).toBeLessThanOrEqual(navTop);
  expect(await bottom('.quick-actions')).toBeLessThanOrEqual(navTop);
  expect(await top('[data-testid="home-wallets"]')).toBeLessThan(navTop);
});

// The owner asked for 200% text in both languages, particularly wallet cards and balances.
for (const language of ['en', 'ar'] as const) {
  test(`200% text: wallet cards and balance figures fit their cards (${language})`, async ({
    page,
  }) => {
    await seed(page);
    if (language === 'ar') await toArabic(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 375, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await home(page);
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth) out.push(`page ${root.scrollWidth}`);
        const boxes = document.querySelectorAll<HTMLElement>(
          '.balance-card, .home-wallets .wallet-tile',
        );
        for (const box of boxes) {
          const b = box.getBoundingClientRect();
          for (const el of box.querySelectorAll<HTMLElement>('.amount, dt, .wallet-tile-name')) {
            const r = el.getBoundingClientRect();
            if (r.left < b.left - 1 || r.right > b.right + 1) {
              out.push(`${el.className} ${el.innerText.slice(0, 20)} outside ${box.className}`);
            }
            // Digits never split across lines: the number is one line wide at most.
            const value = el.querySelector<HTMLElement>('[data-part="number"]');
            if (value && value.getClientRects().length > 1) {
              out.push(`${value.innerText} wraps inside ${box.className}`);
            }
          }
        }
        return out;
      });
      expect(problems, `${language} at ${width} px`).toEqual([]);
    }
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`no sideways scroll on Home from 320 to 1280 px (${scheme})`, async ({ page }) => {
    // Ten Home loads; crossing 1,024 px also loads the other form factor's preferences (EP-053).
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme: scheme });
    await seed(page);
    for (const language of ['en', 'ar'] as const) {
      if (language === 'ar') await toArabic(page);
      for (const width of [320, 375, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await home(page);
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(sideways, `${language} at ${width} px`).toBe(0);
      }
    }
  });
}
