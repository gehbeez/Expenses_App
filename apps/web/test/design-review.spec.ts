import { translate, type Language } from '@expense-planner/ui';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import {
  expect,
  onboard,
  tab,
  test,
  pickCategory,
  pickWallet,
  chooseBudgetCategories,
} from './fixtures.ts';

// Screenshots show screens at rest: bars and charts drawn in full, not mid-animation (EP-099).
test.use({ contextOptions: { reducedMotion: 'reduce' } });

// Screenshots for the owner's design review (EP-088, R14). Runs only on request, in Chromium,
// against a build made with NEXT_PUBLIC_DESIGN_GALLERY=1:
//   NEXT_PUBLIC_DESIGN_GALLERY=1 pnpm build
//   DESIGN_SCREENSHOTS=1 pnpm exec playwright test design-review --project=chromium
// Every figure comes from records entered through the app, except on the gallery page,
// which is labelled as sample data.

const OUT = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-phase1/', import.meta.url),
);

test.skip(process.env['DESIGN_SCREENSHOTS'] !== '1', 'Design review screenshots on request only');

async function addExpense(page: Page, language: Language, amount: string, category: string) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  await tab(page, 'add');
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  await page.getByLabel(t('tx.amount')).fill(amount);
  await pickCategory(page, category);
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 860 },
] as const;

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    const groceries = language === 'en' ? 'Groceries' : 'البقالة';
    const transport = language === 'en' ? 'Transport' : 'المواصلات';
    await addExpense(page, language, '245.60', groceries);
    await addExpense(page, language, '120', transport);

    const shots: { name: string; open: () => Promise<void> }[] = [
      {
        name: 'home',
        open: async () => {
          await tab(page, 'home');
          await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
        },
      },
      {
        name: 'add',
        open: async () => {
          await tab(page, 'add');
          await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
        },
      },
      {
        name: 'wallets',
        open: async () => {
          await tab(page, 'wallets');
          await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
        },
      },
      {
        name: 'settings',
        open: async () => {
          await page.goto('/more/settings/');
          await expect(page.locator('[data-screen-id="S16"]')).toBeVisible();
        },
      },
      {
        name: 'gallery',
        open: async () => {
          await page.goto('/design-system/');
          await expect(page.locator('[data-screen-id="design-system"]')).toBeVisible();
        },
      },
    ];

    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        for (const shot of shots) {
          await shot.open();
          // Wait until the screen has its data, not its loading line.
          await expect(page.getByText(translate(language, 'common.loading'))).toHaveCount(0);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: `${OUT}web-${shot.name}-${language}-${scheme}-${size.name}.png`,
            fullPage: shot.name === 'gallery' || shot.name === 'settings',
          });
        }
      }
    }
  });
}

// Phase 2 PR 2A: the gallery with the new pickers, and the category sheet open.
const OUT_2A = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-phase2a/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Phase 2A (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(180_000);
    mkdirSync(OUT_2A, { recursive: true });
    await onboard(page, { language });
    await page.goto('/design-system/');
    await expect(page.locator('[data-screen-id="design-system"]')).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.evaluate(() => document.fonts.ready);
        const name = `${language}-${scheme}-${size.name}`;
        await page.screenshot({ path: `${OUT_2A}web-gallery-${name}.png`, fullPage: true });
        await page.locator('#gallery-category').click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.screenshot({ path: `${OUT_2A}web-category-sheet-${name}.png` });
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();
      }
    }
  });
}

// Phase 2 PR 2B: the new tabs (R4) on phone and desktop. Before: premium-phase1.
const OUT_2B = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-phase2b/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Phase 2B (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(180_000);
    mkdirSync(OUT_2B, { recursive: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    const groceries = language === 'en' ? 'Groceries' : 'البقالة';
    await addExpense(page, language, '245.60', groceries);
    const shots: { name: string; open: () => Promise<void>; screen: string }[] = [
      { name: 'home', open: () => tab(page, 'home'), screen: 'S02' },
      { name: 'transactions', open: () => tab(page, 'transactions'), screen: 'S03' },
      { name: 'more', open: () => tab(page, 'more'), screen: '' },
      { name: 'wallets', open: () => tab(page, 'wallets'), screen: 'S06' },
    ];
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        for (const shot of shots) {
          await shot.open();
          if (shot.screen)
            await expect(page.locator(`[data-screen-id="${shot.screen}"]`)).toBeVisible();
          else await expect(page.locator('[data-more="S06"]')).toBeVisible();
          await expect(page.getByText(translate(language, 'common.loading'))).toHaveCount(0);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: `${OUT_2B}web-${shot.name}-${language}-${scheme}-${size.name}.png`,
          });
        }
      }
    }
  });
}

// Phase 2 PR 2C: Home (EP-089). Before: premium-phase2b/web-home-*. A fuller profile, entered
// through the app: two wallets, income, expenses in four categories and a budget.
const OUT_2C = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-phase2c/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Phase 2C (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(240_000);
    mkdirSync(OUT_2C, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    await tab(page, 'wallets');
    await page.locator('a[href="/wallets/new/"]').click();
    await page.locator('#wallet-name').fill(language === 'en' ? 'Al Rajhi Bank' : 'بنك الراجحي');
    await page.locator('#wallet-type').selectOption('bank');
    await page.locator('#wallet-opening').fill('8200');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByTestId('balance')).toBeVisible();
    await tab(page, 'add');
    await page.getByRole('radio', { name: t('tx.type.income') }).click();
    await page.getByLabel(t('tx.amount')).fill('9500');
    await pickCategory(page, language === 'en' ? 'Salary' : 'الراتب');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    const spend: [string, string, string][] = [
      ['245.60', 'Groceries', 'البقالة'],
      ['120', 'Transport', 'المواصلات'],
      ['86.25', 'Dining out', 'المطاعم'],
      ['1450', 'Housing & rent', 'السكن والإيجار'],
    ];
    for (const [amount, en, ar] of spend)
      await addExpense(page, language, amount, language === 'en' ? en : ar);
    await tab(page, 'budget');
    await page
      .getByRole('link', { name: t('bud.add') })
      .first()
      .click();
    await page.getByLabel(t('bud.name')).fill(language === 'en' ? 'Food' : 'الطعام');
    await page.getByLabel(t('bud.amount')).fill('600');
    await chooseBudgetCategories(page, [language === 'en' ? 'Groceries' : 'البقالة']);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();

    const ready = async () => {
      await tab(page, 'home');
      await expect(page.locator('[data-screen-id="S02"]')).toBeVisible();
      await expect(page.getByTestId('home-recent')).toBeVisible();
      await expect(page.getByTestId('home-wallets')).toBeVisible();
      await expect(page.getByText(t('common.loading'))).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
    };
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await ready();
        const name = `${OUT_2C}web-home-${language}-${scheme}-${size.name}`;
        await page.screenshot({ path: `${name}.png` });
        await page.screenshot({ path: `${name}-full.png`, fullPage: true });
      }
    }
    // 200% text (the browser's text size doubles the root size), phone, light.
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await ready();
    await page.screenshot({
      path: `${OUT_2C}web-home-${language}-light-phone-text200-full.png`,
      fullPage: true,
    });
  });
}

// Phase 2 PR 2D: Add and edit transaction (S04, EP-090). Before: premium-phase2b/web-add-*
// is not taken, so premium-phase1/web-add-*.
const OUT_2D = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-phase2d/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Phase 2D (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(240_000);
    mkdirSync(OUT_2D, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    const name = (en: string, ar: string) => (language === 'en' ? en : ar);
    await addExpense(page, language, '245.60', name('Groceries', 'البقالة'));
    await addExpense(page, language, '120', name('Transport', 'المواصلات'));
    const open = async () => {
      // Home first, so S04 opens fresh rather than keeping the last pass's type.
      await tab(page, 'home');
      await tab(page, 'add');
      await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
      await expect(page.getByRole('radio', { name: t('tx.type.expense') })).toBeChecked();
      await page.evaluate(() => document.fonts.ready);
    };
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        const shot = (what: string, full = false) =>
          page.screenshot({
            path: `${OUT_2D}web-add-${what}-${language}-${scheme}-${size.name}.png`,
            fullPage: full,
          });
        await open();
        await shot('empty');
        await page.getByLabel(t('tx.amount')).fill('86.25');
        await page.getByTestId('recent-categories').getByRole('button').first().click();
        await shot('filled');
        await page.locator('main details.more-details summary').click();
        await shot('details', true);
        await page.locator('main #tx-category').click();
        await expect(page.locator('dialog.sheet[open]')).toBeVisible();
        await shot('category-sheet');
        await page.keyboard.press('Escape');
        await page.getByRole('radio', { name: t('tx.type.transfer') }).click();
        await shot('transfer', true);
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await open();
    await page.getByLabel(t('tx.amount')).fill('86.25');
    await page.screenshot({
      path: `${OUT_2D}web-add-${language}-light-phone-text200-full.png`,
      fullPage: true,
    });
  });
}

// Phase 2 PR 2E (EP-091): S03 Transactions with day cards, chips and the filter sheet.
const OUT_2E = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-phase2e/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Phase 2E (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(240_000);
    mkdirSync(OUT_2E, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    const name = (en: string, ar: string) => (language === 'en' ? en : ar);
    await addExpense(page, language, '245.60', name('Groceries', 'البقالة'));
    await addExpense(page, language, '120', name('Transport', 'المواصلات'));
    await addExpense(page, language, '38.75', name('Dining out', 'المطاعم'));
    const open = async () => {
      await tab(page, 'home');
      await tab(page, 'transactions');
      await expect(page.getByTestId('history-row')).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready);
    };
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        const shot = (what: string) =>
          page.screenshot({
            path: `${OUT_2E}web-transactions-${what}-${language}-${scheme}-${size.name}.png`,
          });
        await open();
        await shot('list');
        await page.getByRole('button', { name: t('txlist.filters') }).click();
        const sheet = page.locator('[data-screen-id="S19"]');
        await sheet.getByRole('checkbox', { name: t('tx.type.expense'), exact: true }).check();
        await shot('filter-sheet');
        await sheet.getByRole('button', { name: t('filter.apply') }).click();
        await expect(page.getByRole('group', { name: t('txlist.chips') })).toBeVisible();
        await shot('chips');
        await page
          .getByRole('button', { name: t('txlist.clear') })
          .first()
          .click();
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await open();
    await page.screenshot({
      path: `${OUT_2E}web-transactions-${language}-light-phone-text200-full.png`,
      fullPage: true,
    });
  });
}

// Batch 1: Wallets (S06, S07), Budgets (S08, S09) and the Statistics charts (S10).
const OUT_B1 = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-batch1/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Batch 1 (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(300_000);
    mkdirSync(OUT_B1, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    const name = (en: string, ar: string) => (language === 'en' ? en : ar);
    await addExpense(page, language, '245.60', name('Groceries', 'البقالة'));
    await addExpense(page, language, '120', name('Transport', 'المواصلات'));
    await addExpense(page, language, '38.75', name('Dining out', 'المطاعم'));
    await tab(page, 'budget');
    await page
      .getByRole('link', { name: t('bud.add') })
      .first()
      .click();
    await page.getByLabel(t('bud.name')).fill(name('Food', 'الطعام'));
    await page.getByLabel(t('bud.amount')).fill('300');
    await chooseBudgetCategories(page, [name('Groceries', 'البقالة')]);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-testid="budget-card"]')).toHaveCount(1);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        const shot = (what: string, full = false) =>
          page.screenshot({
            path: `${OUT_B1}web-${what}-${language}-${scheme}-${size.name}.png`,
            fullPage: full,
          });
        await tab(page, 'wallets');
        await expect(page.getByTestId('totals')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await shot('wallets');
        await page.locator('.wallet-tile').first().click();
        await expect(page.getByTestId('balance')).toBeVisible();
        await shot('wallet-detail', true);
        await tab(page, 'budget');
        await expect(page.getByTestId('budget-totals')).toBeVisible();
        await shot('budgets', true);
        await page
          .getByRole('link', { name: t('bud.add') })
          .first()
          .click();
        await page.locator('main #budget-categories').click();
        await expect(page.locator('dialog.sheet[open]')).toBeVisible();
        await shot('budget-editor-sheet');
        await page.keyboard.press('Escape');
        await tab(page, 'more');
        await page.getByRole('link', { name: t('screen.S10'), exact: true }).click();
        await expect(page.getByTestId('stats-donut')).toBeVisible();
        await shot('statistics', true);
      }
    }
  });
}

// Batch 2: Settings, the remaining screens, empty states and the Saved message (EP-093,
// EP-098, EP-099). Every figure comes from records entered through the app.
const OUT_B2 = fileURLToPath(
  new URL('../../../docs/design/screenshots/premium-batch2/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Batch 2 (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(600_000);
    mkdirSync(OUT_B2, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    const name = (en: string, ar: string) => (language === 'en' ? en : ar);
    const ready = () => page.evaluate(() => document.fonts.ready);
    const more = async (screen: string) => {
      await tab(page, 'more');
      await page.locator(`[data-more="${screen}"]`).click();
      await expect(page.locator(`[data-screen-id="${screen}"]`).first()).toBeVisible();
      await ready();
    };

    // S01, before anything exists.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.locator('[data-screen-id="S01"]')).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await ready();
        await page.screenshot({
          path: `${OUT_B2}web-welcome-${language}-${scheme}-${size.name}.png`,
        });
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });

    // Empty lists first, then the records that fill them.
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await more('S14');
      await page.screenshot({ path: `${OUT_B2}web-people-empty-${language}-${scheme}-phone.png` });
      await more('S12');
      await page.screenshot({
        path: `${OUT_B2}web-templates-empty-${language}-${scheme}-phone.png`,
      });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await addExpense(page, language, '245.60', name('Groceries', 'البقالة'));
    // The Saved message on S05, right after the save.
    await expect(page.getByTestId('toast')).not.toHaveText('');
    await page.screenshot({ path: `${OUT_B2}web-saved-${language}-light-phone.png` });
    await addExpense(page, language, '120', name('Transport', 'المواصلات'));
    await more('S12');
    await page.getByRole('link', { name: t('tpl.add') }).click();
    await page.getByLabel(t('tpl.title')).fill(name('Weekly groceries', 'بقالة الأسبوع'));
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('template-row')).toHaveCount(1);
    await more('S20');
    await page.getByRole('link', { name: t('rec.add') }).click();
    await page.getByLabel(t('rec.title')).fill(name('Rent', 'الإيجار'));
    await page.getByLabel(t('tx.amount')).fill('3000');
    await pickCategory(page, null, 'rule-category');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('rule-detail')).toBeVisible();
    // The last Saved message has gone before the screens are taken.
    await expect(page.getByTestId('toast')).toHaveText('', { timeout: 6000 });

    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        const shot = (what: string, full = false) =>
          page.screenshot({
            path: `${OUT_B2}web-${what}-${language}-${scheme}-${size.name}.png`,
            fullPage: full,
          });
        await tab(page, 'more');
        await expect(page.locator('[data-more="S16"]')).toBeVisible();
        await ready();
        await shot('more');
        await page.locator('[data-more="S16"]').click();
        await expect(page.getByTestId('settings-general')).toBeVisible();
        await ready();
        await shot('settings', true);
        await page.getByTestId('settings-backup').click();
        await expect(page.getByTestId('backup')).toBeVisible();
        await shot('settings-backup', true);
        await tab(page, 'transactions');
        await page.getByTestId('history-row').first().getByRole('link').click();
        await expect(page.getByTestId('detail-amount')).toBeVisible();
        await ready();
        await shot('transaction-detail', true);
        await page.getByRole('link', { name: t('refund.add') }).click();
        await expect(page.locator('[data-variant="refund"]')).toBeVisible();
        await shot('refund-form', true);
        await more('S11');
        await shot('categories', true);
        await more('S12');
        await shot('templates');
        await page.getByRole('link', { name: t('tpl.edit') }).click();
        await expect(page.locator('[data-screen-id="S13"]')).toBeVisible();
        await shot('template-editor', true);
        await more('S15');
        await shot('debts-empty');
        await more('S20');
        await shot('recurring', true);
        await page.getByTestId('rule-row').getByRole('link').click();
        await expect(page.getByTestId('rule-detail')).toBeVisible();
        await shot('rule-detail', true);
        await more('S17');
        await shot('sync');
      }
    }

    // 200% text, phone, in light.
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const [what, screen] of [
      ['settings', 'S16'],
      ['templates', 'S12'],
      ['recurring', 'S20'],
    ] as const) {
      await more(screen);
      await page.screenshot({
        path: `${OUT_B2}web-${what}-${language}-light-phone-text200-full.png`,
        fullPage: true,
      });
    }
    await tab(page, 'transactions');
    await page.getByTestId('history-row').first().getByRole('link').click();
    await expect(page.getByTestId('detail-amount')).toBeVisible();
    await page.screenshot({
      path: `${OUT_B2}web-transaction-detail-${language}-light-phone-text200-full.png`,
      fullPage: true,
    });
  });
}

// EP-094: bill photos on S04, S05, the viewer, the S03 mark and the backup screen. The photos
// are drawn in the page, so no real bill is used.
const OUT_094 = fileURLToPath(new URL('../../../docs/design/screenshots/ep-094/', import.meta.url));

async function billImage(page: Page, label: string, tint: string) {
  const base64 = await page.evaluate(
    ({ label, tint }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 1200;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, 900, 1200);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(120, 80, 660, 1040);
      ctx.fillStyle = '#1b2a4a';
      ctx.font = 'bold 56px sans-serif';
      ctx.fillText('RECEIPT', 300, 200);
      ctx.font = '40px sans-serif';
      for (let i = 0; i < 8; i += 1) ctx.fillRect(180, 300 + i * 80, 380 - (i % 3) * 60, 18);
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText(label, 220, 1000);
      return canvas.toDataURL('image/png').split(',')[1]!;
    },
    { label, tint },
  );
  return { name: 'bill.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, EP-094 photos (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(300_000);
    mkdirSync(OUT_094, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    const ready = () => page.evaluate(() => document.fonts.ready);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('245.60');
    await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة');
    await page
      .getByTestId('photo-add-input')
      .setInputFiles([
        await billImage(page, '245.60', '#d9c7a3'),
        await billImage(page, '18.00', '#c9d6e3'),
      ]);
    await expect(page.getByTestId('photo-pending')).toHaveCount(2);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.getByTestId('photo-field').scrollIntoViewIfNeeded();
        await ready();
        await page.screenshot({
          path: `${OUT_094}web-add-photos-${language}-${scheme}-${size.name}.png`,
        });
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('photos-section').getByTestId('photo-item')).toHaveCount(2);
    await expect(page.getByTestId('toast')).toHaveText('', { timeout: 6000 });
    const open = page.getByRole('button', {
      name: t('photo.open').replace('{n}', '1').replace('{total}', '2'),
      exact: true,
    });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.getByTestId('photos-section').scrollIntoViewIfNeeded();
        await ready();
        await page.screenshot({
          path: `${OUT_094}web-detail-photos-${language}-${scheme}-${size.name}.png`,
        });
        await open.click();
        await expect(page.getByTestId('photo-viewer').locator('img')).toBeVisible();
        await ready();
        await page.screenshot({
          path: `${OUT_094}web-viewer-${language}-${scheme}-${size.name}.png`,
        });
        await page.keyboard.press('Escape');
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await tab(page, 'transactions');
    await expect(page.getByTestId('photo-mark')).toBeVisible();
    await page.screenshot({ path: `${OUT_094}web-transactions-mark-${language}-light-phone.png` });
    await tab(page, 'more');
    await page.locator('[data-more="S16"]').click();
    await page.getByTestId('settings-backup').click();
    await expect(page.getByTestId('backup-photos')).toBeVisible();
    await page.getByTestId('backup-photos').scrollIntoViewIfNeeded();
    await ready();
    await page.screenshot({ path: `${OUT_094}web-backup-photos-${language}-light-phone.png` });
    // 200% text: S05 with its photos.
    await page.goBack();
    await page.goBack();
    await page.goBack();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await tab(page, 'transactions');
    await page.getByTestId('history-row').first().getByRole('link').click();
    await expect(page.getByTestId('photos-section')).toBeVisible();
    await ready();
    await page.screenshot({
      path: `${OUT_094}web-detail-photos-${language}-light-phone-text200-full.png`,
      fullPage: true,
    });
  });
}

// EP-095: savings goals on S28 (list, form, detail by hand and by wallet) and the Home Goals card.
const OUT_095 = fileURLToPath(new URL('../../../docs/design/screenshots/ep-095/', import.meta.url));

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, EP-095 goals (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(300_000);
    mkdirSync(OUT_095, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    const ready = () => page.evaluate(() => document.fonts.ready);
    const shoot = async (name: string, scroll?: string) => {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        for (const size of SIZES) {
          await page.setViewportSize({ width: size.width, height: size.height });
          if (scroll) await page.getByTestId(scroll).scrollIntoViewIfNeeded();
          await ready();
          await page.screenshot({
            path: `${OUT_095}web-${name}-${language}-${scheme}-${size.name}.png`,
          });
        }
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 390, height: 844 });
    };
    const more = async () => {
      await tab(page, 'more');
      await page.locator('[data-more="S28"]').click();
      await expect(page.locator('[data-screen-id="S28"]')).toBeVisible();
    };
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '12480.50' });
    await addExpense(page, language, '245.60', language === 'en' ? 'Groceries' : 'البقالة');
    await more();
    await shoot('goals-empty');
    await page.locator('main a[href="/goal/edit/"]').first().click();
    await page.getByLabel(t('goal.name')).fill(language === 'en' ? 'Summer trip' : 'رحلة الصيف');
    await page.getByLabel(t('goal.target')).fill('18000');
    await page.getByLabel(t('goal.targetDate')).fill('2027-06-30');
    await page.getByTestId('goal-wallet-choices').getByRole('checkbox').first().check();
    await shoot('goal-form');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('goal-percent')).toBeVisible();
    await expect(page.getByTestId('toast')).toHaveText('', { timeout: 6000 });
    await shoot('goal-wallets');
    await more();
    await page.locator('main a[href="/goal/edit/"]').first().click();
    await page.getByLabel(t('goal.name')).fill(language === 'en' ? 'Gift' : 'هدية');
    await page.getByLabel(t('goal.target')).fill('1500');
    await page.getByRole('radio', { name: t('goal.source.manual') }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    const form = page.getByTestId('goal-entry-form');
    await form.getByLabel(t('goal.entry.amount')).fill('600');
    await form.getByLabel(t('goal.entry.note')).fill(language === 'en' ? 'Bonus' : 'مكافأة');
    await form.getByRole('button', { name: t('goal.entry.save') }).click();
    await expect(page.getByTestId('goal-entry')).toHaveCount(1);
    await form.getByRole('radio', { name: t('goal.entry.takeBack') }).click();
    await form.getByLabel(t('goal.entry.amount')).fill('150');
    await form.getByRole('button', { name: t('goal.entry.save') }).click();
    await expect(page.getByTestId('goal-entry')).toHaveCount(2);
    await expect(page.getByTestId('toast')).toHaveText('', { timeout: 6000 });
    await shoot('goal-manual');
    await more();
    await shoot('goals-list');
    await tab(page, 'home');
    await shoot('home-goals', 'widget-goals');
    // 200% text: the list and the detail of the goal set aside by hand.
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await more();
    await ready();
    await page.screenshot({
      path: `${OUT_095}web-goals-list-${language}-light-phone-text200-full.png`,
      fullPage: true,
    });
    await page.getByRole('link', { name: language === 'en' ? 'Gift' : 'هدية' }).click();
    await expect(page.getByTestId('goal-entries')).toBeVisible();
    await ready();
    await page.screenshot({
      path: `${OUT_095}web-goal-manual-${language}-light-phone-text200-full.png`,
      fullPage: true,
    });
  });
}

// Batch 7 (EP-065): S12 with a favourite and the archived section open, for the owner's review.
const OUT_B7 = fileURLToPath(new URL('../../../docs/ep-065/', import.meta.url));

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Batch 7 (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(300_000);
    mkdirSync(OUT_B7, { recursive: true });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    const name = (en: string, ar: string) => (language === 'en' ? en : ar);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '1000' });
    await tab(page, 'more');
    await page.locator('[data-more="S12"]').click();
    await expect(page.locator('[data-screen-id="S12"]')).toBeVisible();
    const templates: [string, string][] = [
      [name('Rent', 'الإيجار'), '3000'],
      [name('Weekly groceries', 'بقالة الأسبوع'), '250'],
      [name('Coffee', 'قهوة'), '18'],
    ];
    for (const [title, amount] of templates) {
      await page
        .getByRole('link', { name: t('tpl.add') })
        .first()
        .click();
      await page.getByLabel(t('tpl.title')).fill(title);
      await pickWallet(page, t('onboarding.wallet.defaultName'), 'template-wallet');
      await page.getByLabel(t('tpl.amount')).fill(amount);
      await page.getByRole('button', { name: t('common.save'), exact: true }).click();
      await expect(page.locator(`[data-template="${title}"]`)).toBeVisible();
    }
    await page
      .getByRole('button', { name: t('tpl.favouriteFor').replace('{title}', templates[0]![0]) })
      .click();
    await page
      .locator(`[data-template="${templates[2]![0]}"]`)
      .getByRole('button', { name: t('tpl.archive') })
      .click();
    await page.getByTestId('templates-archived').locator('summary').click();
    await expect(page.getByTestId('toast')).toHaveText('', { timeout: 6000 });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `${OUT_B7}web-s12-${language}-${scheme}-${size.name}.png`,
          fullPage: true,
        });
      }
    }
  });
}

// Batch 8 (EP-056, EP-053): Home with Coming up, and the Customize Home sheet, for the owner's
// review. The clock is fixed on Wednesday 4 Nov 2026 in Riyadh, as in the Batch 8 spec.
const OUT_B8 = fileURLToPath(new URL('../../../docs/design/screenshots/batch-8/', import.meta.url));

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, Batch 8 (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(300_000);
    mkdirSync(OUT_B8, { recursive: true });
    await page.clock.install({ time: new Date('2026-11-04T10:00:00+03:00') });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '1000' });
    await addExpense(page, language, '40', language === 'en' ? 'Groceries' : 'البقالة');
    for (const [title, amount, start] of [
      ['Internet', '120', '2026-11-04'],
      ['Gym', '90', '2026-11-07'],
    ] as const) {
      await tab(page, 'more');
      await page.locator('a[data-more][href^="/more/recurring"]').click();
      await page.getByRole('link', { name: t('rec.add') }).click();
      await page.getByLabel(t('rec.title'), { exact: true }).fill(title);
      await page.getByLabel(t('tx.amount')).fill(amount);
      await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة', 'rule-category');
      await page.getByLabel(t('rec.start')).fill(start);
      await page.getByRole('button', { name: t('common.save'), exact: true }).click();
      await expect(page.getByTestId('rule-detail')).toBeVisible();
    }
    // Catch-up runs on open: today's date then waits for the user.
    await page.reload();
    await tab(page, 'home');
    await expect(page.getByTestId('widget-commitments')).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await expect(page.getByTestId('widget-commitments')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `${OUT_B8}web-home-${language}-${scheme}-${size.name}.png`,
          fullPage: true,
        });
        await page.getByTestId('customize-home').click();
        await expect(page.getByTestId('customize-panel')).toBeVisible();
        await page.screenshot({
          path: `${OUT_B8}web-customize-${language}-${scheme}-${size.name}.png`,
        });
        await page.getByRole('button', { name: t('home.customize.done') }).click();
      }
    }
  });
}

// EP-038 PR C: buying in installments, the debt with its financing and schedule, and early
// settlement, for the owner's review. The clock is fixed on Thursday 3 Dec 2026 in Riyadh.
const OUT_EP038 = fileURLToPath(
  new URL('../../../docs/design/screenshots/ep-038/', import.meta.url),
);

for (const language of ['en', 'ar'] as const) {
  test(`design review screenshots, EP-038 (${language})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Screenshots are taken in Chromium only');
    test.setTimeout(300_000);
    mkdirSync(OUT_EP038, { recursive: true });
    await page.clock.install({ time: new Date('2026-12-03T10:00:00+03:00') });
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboard(page, { language, opening: '5000' });
    await tab(page, 'more');
    await page.locator('a[data-more][href^="/more/debts"]').click();
    await page.getByRole('link', { name: t('inst.buy') }).click();
    await page.getByLabel(t('inst.whatBought')).fill('Phone');
    await page.getByLabel(t('inst.price')).fill('1200');
    await page.getByLabel(t('inst.category')).selectOption({ index: 1 });
    await page.locator('#inst-provider').fill('Tabby');
    await page.getByLabel(t('inst.downPayment')).fill('200');
    await page.getByRole('button', { name: t('inst.addCharge') }).click();
    await page.getByLabel(t('inst.chargeAmount')).fill('60');
    await page.getByLabel(t('inst.count')).fill('4');
    await expect(page.getByTestId('inst-each')).toContainText('265.00');
    const shoot = async (name: string) => {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        for (const size of SIZES) {
          await page.setViewportSize({ width: size.width, height: size.height });
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: `${OUT_EP038}web-${name}-${language}-${scheme}-${size.name}.png`,
            fullPage: true,
          });
        }
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 390, height: 844 });
    };
    await shoot('installment-form');
    await page.getByRole('button', { name: t('inst.save') }).click();
    await expect(page.getByTestId('financing')).toBeVisible();
    await page.getByRole('link', { name: t('debt.pay') }).click();
    await page.getByLabel(t('payment.amount')).fill('265');
    await page.getByRole('button', { name: t('payment.save') }).click();
    await expect(page.getByTestId('financing-owed')).toContainText('795.00');
    await shoot('debt-financed');
    await page.getByRole('link', { name: t('inst.settleEarly') }).click();
    await expect(page.getByTestId('settle-preview')).toBeVisible();
    await shoot('settle-early');
  });
}
