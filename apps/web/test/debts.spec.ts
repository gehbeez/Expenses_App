import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, test, pickCategory, moreDetails } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-016 (Batch 6 PR A): S14 people and S15 debts, offline, in both languages. AT-08: a
// receivable of 500 SAR, 200 received into a wallet: 300 outstanding, wallet +200, no income.

type Key = Parameters<typeof translate>[1];

async function addPerson(page: Page, language: Language, name: string) {
  const t = (key: Key) => translate(language, key);
  await more(page, 'people');
  await expect(page.locator('[data-screen-id="S14"]')).toBeVisible();
  await page.getByRole('link', { name: t('people.add') }).click();
  await page.getByLabel(t('people.name'), { exact: true }).fill(name);
  await page.getByLabel(t('people.group')).selectOption('friends');
  await page.getByRole('button', { name: t('people.save') }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

async function walletBalance(page: Page) {
  await tab(page, 'wallets');
  await page.locator('.wallet-row').first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  return page.getByTestId('balance');
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`AT-08 (${language}): a partial payment leaves the exact outstanding amount, never income`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '500' });
    await goOffline(page);
    // S02 shows its figures once an expense exists (EP-012 checklist).
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('10');
    await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await addPerson(page, language, 'Khalid');

    await page.getByRole('link', { name: t('people.addDebt') }).click();
    await expect(page.getByRole('radio', { name: t('debt.direction.receivable') })).toBeChecked();
    await page.getByLabel(t('debt.amount')).fill('500');
    await page.getByRole('button', { name: t('debt.save') }).click();
    await expect(page.getByTestId('debt-outstanding')).toContainText('500.00');
    await expect(await walletBalance(page)).toContainText('490.00');

    await more(page, 'debts');
    await page.locator('[data-testid="debt-row"][data-counterparty="Khalid"] a').click();
    await page.getByRole('link', { name: t('debt.pay') }).click();
    await page.getByLabel(t('payment.amount')).fill('200');
    await expect(page.getByTestId('payment-preview')).toContainText('300.00');
    await page.getByRole('button', { name: t('payment.save') }).click();
    await expect(page.getByTestId('debt-outstanding')).toContainText('300.00');
    await expect(page.getByTestId('debt-status')).toHaveAttribute('data-status', 'partial');
    await expect(page.getByTestId('payment-row')).toHaveCount(1);

    await expect(await walletBalance(page)).toContainText('690.00');
    await tab(page, 'home');
    await expect(page.getByTestId('tile-income')).toContainText('0.00');
    await expect(page.getByTestId('debts-owed-to-me')).toContainText('300.00');
    await expect(page.getByTestId('debts-i-owe')).toContainText('0.00');
  });
}

const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);

async function receivable(page: Page, name: string, amount: string) {
  await more(page, 'debts');
  await page.getByRole('link', { name: t('debt.add') }).click();
  await page.getByLabel(t('debt.counterpartyName')).fill(name);
  await page.getByLabel(t('debt.amount')).fill(amount);
  await page.getByRole('button', { name: t('debt.save') }).click();
  await expect(page.getByTestId('debt-outstanding')).toContainText(amount);
}

test('overpayment is refused, and the extra can become a debt the other way (ADR-004)', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await goOffline(page);
  await receivable(page, 'Sara', '100');
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await page.getByLabel(t('payment.amount')).fill('150');
  await expect(page.getByTestId('payment-excess')).toContainText('50.00');
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(page.locator('.field-error')).toHaveText(t('debt.error.overpayment'));
  await page.getByTestId('payment-excess').getByRole('checkbox').check();
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(page.getByTestId('debt-status')).toHaveAttribute('data-status', 'settled');

  await more(page, 'debts');
  await page.getByLabel(t('debt.direction')).selectOption('payable');
  await expect(page.getByTestId('debt-row')).toHaveCount(1);
  await expect(page.getByTestId('debt-row')).toContainText('50.00');
  await expect(await walletBalance(page)).toContainText('650.00');
});

test('a write-off closes the debt with no wallet change; Reopen and a cancelled payment undo', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  await goOffline(page);
  await receivable(page, 'Omar', '80');
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await page.getByLabel(t('payment.amount')).fill('30');
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(page.getByTestId('debt-outstanding')).toContainText('50.00');

  await page.getByRole('button', { name: t('debt.writeOff') }).click();
  // EP-038 (Q4): the write-off panel takes an optional reason before it posts.
  await page
    .getByTestId('write-off')
    .getByRole('button', { name: t('debt.writeOff') })
    .click();
  await expect(page.getByTestId('debt-status')).toHaveAttribute('data-status', 'writtenOff');
  await expect(page.getByTestId('debt-outstanding')).toContainText('0.00');
  await page.getByRole('button', { name: t('debt.reopen') }).click();
  await expect(page.getByTestId('debt-outstanding')).toContainText('50.00');

  await page.getByRole('button', { name: t('debt.payment.void') }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('debt.payment.void') })
    .click();
  await expect(page.getByTestId('debt-outstanding')).toContainText('80.00');
  await expect(page.locator('.badge-voided')).toBeVisible();
  await expect(await walletBalance(page)).toContainText('500.00');
});

test('a person on S04 shows on S05 and S14, and S19 filters by person (D5)', async ({ page }) => {
  await onboard(page, { opening: '500' });
  await goOffline(page);
  await addPerson(page, 'en', 'Huda');
  const expense = async (amount: string, person: string | null) => {
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill(amount);
    await pickCategory(page, 'Groceries');
    if (person) {
      await moreDetails(page);
      await page.getByLabel(t('tx.person')).selectOption({ label: person });
    }
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  };
  await expense('12', 'Huda');
  await expect(page.locator('.fact', { hasText: t('tx.person.with') })).toContainText('Huda');
  await expense('8', null);

  await more(page, 'people');
  await page.getByRole('link', { name: 'Huda' }).click();
  await expect(page.getByTestId('person-transaction')).toHaveCount(1);

  await more(page, 'transactions');
  await page.getByRole('button', { name: t('txlist.filters') }).click();
  // EP-040: S19's For group lists people too; this is the People filter (EP-016, D5).
  await page
    .getByRole('group', { name: t('filter.people'), exact: true })
    .getByRole('checkbox', { name: 'Huda' })
    .check();
  await page.getByRole('button', { name: t('filter.apply') }).click();
  await expect(page.getByTestId('history-row')).toHaveCount(1);
  await expect(page.getByTestId('history-row')).toContainText('12.00');
});
