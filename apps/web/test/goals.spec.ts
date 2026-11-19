import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-095 (ADR-041): S28 savings goals, offline, in both languages. A goal only tracks: no goal
// action changes a wallet balance.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  // Analyse the settled page: mid fade-in, the "Saved" message (EP-099) has not reached its
  // final colours yet.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

async function walletBalance(page: Page) {
  await tab(page, 'wallets');
  await page.locator('.wallet-row').first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  return page.getByTestId('balance');
}

async function newGoal(
  page: Page,
  language: Language,
  options: { name: string; amount: string; manual?: boolean; date?: string },
) {
  const t = (key: Key) => translate(language, key);
  await more(page, 'goals');
  await expect(page.locator('[data-screen-id="S28"]')).toBeVisible();
  await page.locator('main a[href="/goal/edit/"]').first().click();
  await page.getByLabel(t('goal.name')).fill(options.name);
  await page.getByLabel(t('goal.target')).fill(options.amount);
  if (options.date) await page.getByLabel(t('goal.targetDate')).fill(options.date);
  if (options.manual) {
    await page.getByRole('radio', { name: t('goal.source.manual') }).click();
  } else {
    await page.getByTestId('goal-wallet-choices').getByRole('checkbox').first().check();
  }
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.getByRole('heading', { name: options.name })).toBeVisible();
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`EP-095 (${language}): a goal follows its wallet; Home shows it; nothing moves`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '3000' });
    await goOffline(page);
    // S02 shows its cards once an expense exists (EP-012 checklist).
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('100');
    await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();

    // The empty list offers one action (EP-093).
    await more(page, 'goals');
    await expect(page.getByTestId('goals-empty')).toBeVisible();
    await axe(page);

    await newGoal(page, language, { name: 'Trip', amount: '5800', date: '2099-12-31' });
    // 2,900 of 5,800: 50%.
    await expect(page.getByTestId('goal-percent')).toHaveText(t('goal.percent', { percent: '50' }));
    await expect(page.getByTestId('goal-saved')).toContainText('2,900.00');
    await expect(page.getByTestId('goal-need')).toBeVisible();
    await expect(page.getByTestId('goal-wallet')).toHaveCount(1);
    await axe(page);

    // A second goal cannot take the same wallet (D4): its checkbox is off and says why.
    await more(page, 'goals');
    await page.locator('main a[href="/goal/edit/"]').first().click();
    await expect(
      page.getByTestId('goal-wallet-choices').getByRole('checkbox').first(),
    ).toBeDisabled();
    await expect(page.getByTestId('goal-wallet-choices')).toContainText(
      t('goal.wallet.usedBy', { name: 'Trip' }),
    );
    await axe(page);

    await tab(page, 'home');
    const card = page.getByTestId('widget-goals');
    await expect(card).toBeVisible();
    await expect(card.locator('[data-goal="Trip"]')).toBeVisible();
    await card.getByRole('link', { name: t('goal.home.all', { n: '1' }) }).click();
    await expect(page.locator('[data-screen-id="S28"]')).toBeVisible();

    await expect(await walletBalance(page)).toContainText('2,900.00');
  });

  test(`EP-095 (${language}): set aside by hand, take back, complete, reopen and delete`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await newGoal(page, language, { name: 'Gift', amount: '1000', manual: true });
    const entry = async (direction: 'add' | 'takeBack', amount: string) => {
      const form = page.getByTestId('goal-entry-form');
      await form
        .getByRole('radio', {
          name: t(direction === 'add' ? 'goal.entry.add' : 'goal.entry.takeBack'),
        })
        .click();
      await form.getByLabel(t('goal.entry.amount')).fill(amount);
      await form.getByRole('button', { name: t('goal.entry.save') }).click();
    };
    await entry('add', '400');
    await expect(page.getByTestId('goal-entry')).toHaveCount(1);
    await entry('takeBack', '150');
    await expect(page.getByTestId('goal-entry')).toHaveCount(2);
    await expect(page.getByTestId('goal-percent')).toHaveText(t('goal.percent', { percent: '25' }));
    // D5: never below zero.
    await entry('takeBack', '300');
    await expect(page.locator('main .field-error')).toContainText(t('goal.error.belowZero'));
    await expect(page.getByTestId('goal-entry')).toHaveCount(2);
    await axe(page);

    // D7: complete moves it to Completed; reopen brings it back.
    await page.getByTestId('goal-complete').click();
    await expect(page.getByTestId('goal-reopen')).toBeVisible();
    await expect(page.getByTestId('goal-entry-form')).toHaveCount(0);
    await more(page, 'goals');
    await expect(page.getByTestId('goals-completed')).toBeVisible();
    await page.getByTestId('goals-completed').locator('summary').click();
    await page.getByRole('link', { name: 'Gift' }).click();
    await page.getByTestId('goal-reopen').click();
    await expect(page.getByTestId('goal-complete')).toBeVisible();

    await page.getByTestId('goal-delete').click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('goal.delete') })
      .click();
    await expect(page.locator('[data-screen-id="S28"]')).toBeVisible();
    await expect(page.getByTestId('goals-empty')).toBeVisible();
    await expect(await walletBalance(page)).toContainText('1,000.00');
  });
}
