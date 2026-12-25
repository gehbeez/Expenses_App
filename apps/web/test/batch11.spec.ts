import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import {
  expect,
  goOffline,
  moreDetails,
  onboard,
  pickCategory,
  pickWallet,
  test,
} from './fixtures.ts';
import { more, tab } from './routes.ts';

// Batch 11 PR B (EP-040, EP-058, EP-041): who an expense is for, S03 marks and the For filter,
// S22 adding up to the total, a member budget on S08 and S14, a credit wallet's panel and its
// cards on S07, and a card on S04 and S03. Offline, in English and Arabic. Nothing here posts
// more than the expenses themselves.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  // A cancelled animation (a form closing) rejects its promise; it has finished all the same.
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
  );
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

const groceries = (language: Language) => (language === 'en' ? 'Groceries' : 'البقالة');

async function addPerson(
  page: Page,
  language: Language,
  name: string,
  options: { family?: boolean; self?: boolean } = {},
) {
  const t = (key: Key) => translate(language, key);
  await more(page, 'people');
  await expect(page.locator('[data-screen-id="S14"]')).toBeVisible();
  await page.getByRole('link', { name: t('people.add') }).click();
  await page.getByLabel(t('people.name'), { exact: true }).fill(name);
  if (options.family) await page.getByLabel(t('people.group')).selectOption('family');
  if (options.self) await page.getByTestId('person-self').check();
  await page.getByRole('button', { name: t('people.save') }).click();
  await expect(page.locator('[data-screen-id="S14"] h1')).toContainText(name);
}

/** An expense on S04, optionally split between people by percent. */
async function addExpense(
  page: Page,
  language: Language,
  amount: string,
  split: readonly { person: string; percent: string }[] = [],
) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);
  await tab(page, 'add');
  await page.getByLabel(t('tx.amount')).fill(amount);
  await pickCategory(page, groceries(language));
  if (split.length > 0) {
    await moreDetails(page);
    await page.getByLabel(t('for.label')).selectOption({ label: t('for.split') });
    for (const [index, line] of split.entries()) {
      if (index >= 2) await page.getByRole('button', { name: t('for.addPerson') }).click();
      const n = String(index + 1);
      await page
        .getByLabel(t('for.person', { n }), { exact: true })
        .selectOption({ label: line.person });
      await page.getByLabel(t('for.share.percent', { n, currency: 'SAR' })).fill(line.percent);
    }
    await expect(page.getByTestId('for-remainder')).toHaveText(t('for.allShared'));
  }
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);
  const me = t('family.me', { name: 'Omar' });

  test(`For and S22 (${language}): shares on S05 and S03, rows add up to the total`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await addPerson(page, language, 'Omar', { self: true });
    await addPerson(page, language, 'Sara', { family: true });

    await addExpense(page, language, '100', [
      { person: me, percent: '60' },
      { person: 'Sara', percent: '40' },
    ]);
    const facts = page.getByTestId('for-facts');
    await expect(facts).toContainText(me);
    await expect(facts).toContainText('60.00');
    await expect(facts).toContainText('40.00');
    await axe(page);
    await addExpense(page, language, '50');

    // S03: the mark, then the For filter with the chosen person's part beside the payment.
    await tab(page, 'transactions');
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await expect(page.getByTestId('history-row').first()).not.toContainText(
      t('txlist.for', { names: '' }).trim(),
    );
    await page.getByRole('button', { name: t('txlist.filters') }).click();
    await page
      .locator('dialog.sheet[open]')
      .getByRole('group', { name: t('filter.for'), exact: true })
      .getByRole('checkbox', { name: 'Sara' })
      .check();
    await page
      .locator('dialog.sheet[open]')
      .getByRole('button', { name: t('filter.apply') })
      .click();
    await expect(page.getByTestId('history-row')).toHaveCount(1);
    await expect(page.getByTestId('for-part')).toContainText('40.00');
    // The mark names the person marked "This is me" as on every screen (owner, 2026-12-13).
    await expect(page.getByTestId('history-row')).toContainText(
      t('txlist.for', { names: `${me}, Sara` }),
    );

    // S22: Me 60, Sara 40, Not attributed 50, total 150 (section 3).
    await more(page, 'family');
    await expect(page.locator('[data-screen-id="S22"]')).toBeVisible();
    await expect(page.getByTestId('family-total')).toContainText('150.00');
    await expect(page.locator('[data-testid="family-row"][data-person="Omar"]')).toContainText(
      '60.00',
    );
    await expect(page.locator('[data-testid="family-row"][data-person="Sara"]')).toContainText(
      '40.00',
    );
    await expect(page.getByTestId('family-not-attributed')).toContainText('50.00');
    await axe(page);
    // A row opens S03 with the For filter: only the split expense.
    await page.locator('[data-testid="family-not-attributed"] a').click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('history-row')).toHaveCount(1);
  });

  test(`member budget (${language}): on S08 and S14, never in "total budgeted"`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await addPerson(page, language, 'Sara', { family: true });
    // One person: a plain "For Sara".
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('80');
    await pickCategory(page, groceries(language));
    await moreDetails(page);
    await page.getByLabel(t('for.label')).selectOption({ label: 'Sara' });
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('for-facts')).toContainText('80.00');

    await tab(page, 'budget');
    await expect(page.getByTestId('member-budgets-empty')).toBeVisible();
    // EP-118: S08's budgets load above this link and push it down 224 px. Wait for S08 itself
    // (the tab click returns while the last screen is still shown), then until nothing on it is
    // loading, or the click can land on the section instead of the link.
    await expect(page.locator('[data-screen-id="S08"]')).toBeVisible();
    await expect(page.locator('main [role="status"]')).toHaveCount(0);
    await page.getByRole('link', { name: t('member.add') }).click();
    await page.locator('#member-person').selectOption({ label: 'Sara' });
    await page.locator('#member-name').fill('Sara');
    await page.locator('#member-amount').fill('100');
    await axe(page);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    const card = page.locator('[data-testid="member-budget-card"][data-budget="Sara"]');
    await expect(card.getByTestId('member-budget-spent')).toContainText('80.00');
    await expect(card).toHaveAttribute('data-status', 'approaching');
    // Not a category budget: S08's totals stay empty.
    await expect(page.getByTestId('budget-totals')).toHaveCount(0);

    await more(page, 'people');
    await page.getByTestId('family-chip').click();
    await page.getByRole('link', { name: 'Sara' }).click();
    await expect(page.getByTestId('person-spent-amount')).toContainText('80.00');
    await expect(page.getByTestId('person-member-budgets')).toContainText('100.00');
    await axe(page);
  });

  test(`credit wallet and cards (${language}): panel figures, a card on S04 and S03`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    await tab(page, 'wallets');
    await page.locator('a[href="/wallets/new/"]').first().click();
    await page.locator('#wallet-name').fill('Visa');
    await page.locator('#wallet-type').selectOption('credit');
    await page.getByRole('button', { name: t('onboarding.wallet.create') }).click();
    await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();

    await page.getByRole('button', { name: t('wallet.edit') }).click();
    await page.locator('#wallet-creditLimit').fill('5000');
    // Never today: on a statement day the day's purchases belong to the statement just closed,
    // so the current cycle is empty (it failed on CI on 2026-12-25 with a fixed day 25).
    await page.locator('#wallet-statementDay').fill(String((new Date().getDate() % 28) + 1));
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('credit-limit')).toContainText('5,000.00');
    await expect(page.getByTestId('credit-available')).toContainText('5,000.00');

    await page.getByRole('button', { name: t('card.add') }).click();
    await page.locator('#card-nickname').fill('Travel');
    await page.locator('#card-last4').fill('4242');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('card-row')).toContainText('4242');
    await axe(page);

    // An expense on that card; the card names how it was paid, and adds no balance.
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('300');
    await pickCategory(page, groceries(language));
    await page.locator('main #tx-wallet').click();
    await page.locator('dialog.sheet[open] .choice-row:has(.choice-name:text-is("Visa"))').click();
    await moreDetails(page);
    await page.getByLabel(t('card.paidWith')).selectOption({ index: 1 });
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('card-fact')).toContainText('4242');

    await tab(page, 'transactions');
    await expect(page.getByTestId('history-row').first()).toContainText('4242');
    await tab(page, 'wallets');
    await page.locator('.wallet-row[data-wallet="Visa"]').getByRole('link').click();
    await expect(page.getByTestId('credit-outstanding')).toContainText('300.00');
    await expect(page.getByTestId('credit-available')).toContainText('4,700.00');

    // A cash withdrawal from the card is a transfer out: in the balance, not in Spent or Payments.
    await tab(page, 'add');
    await page.getByRole('radio', { name: t('tx.type.transfer') }).check();
    await page.getByLabel(t('tx.amount')).fill('200');
    await pickWallet(page, 'Visa');
    await pickWallet(page, t('onboarding.wallet.defaultName'), 'tx-destination');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await tab(page, 'wallets');
    await page.locator('.wallet-row[data-wallet="Visa"]').getByRole('link').click();
    await expect(page.getByTestId('credit-outstanding')).toContainText('500.00');
    const cycle = page.getByTestId('credit-cycle');
    const spent = cycle.getByRole('link', { name: new RegExp(t('credit.cycle.spent')) });
    await expect(spent).toContainText('300.00');
    await expect(
      cycle.getByRole('link', { name: new RegExp(t('credit.cycle.payments')) }),
    ).toContainText('0.00');
    // Spent opens S03 on exactly its rows: the purchase, not the withdrawal.
    await spent.click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('history-row')).toHaveCount(1);
    await expect(page.getByTestId('history-row')).toContainText('300.00');
    await expect(page.getByTestId('chip-cash')).toContainText(t('txlist.chip.cashOut'));
    await axe(page);
  });
}
