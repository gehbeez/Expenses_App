import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-113 (ADR-049): a paid charge on money lent given back. Cash leaves the wallet, net income
// falls in the return's month, what is owed stays; deleting it restores every figure. Offline, in
// English and Arabic; a move to another debt's charge restarts the form (ADR-047).

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

/** Money lent to `name` with a charge of `charge`, paid in full with 100 of principal. */
async function lendAndPayCharge(page: Page, language: Language, name: string, charge: string) {
  const t = (key: Key) => translate(language, key);
  await more(page, 'debts');
  await page.getByRole('link', { name: t('debt.add') }).click();
  await page.getByLabel(t('debt.counterpartyName')).fill(name);
  await page.getByLabel(t('debt.amount')).fill('300');
  await page.getByRole('button', { name: t('debt.save') }).click();
  await page.getByRole('button', { name: t('lent.add') }).click();
  await page.getByLabel(t('lent.amount')).fill(charge);
  await page.getByRole('button', { name: t('lent.save') }).click();
  await expect(page.getByTestId('lent-charge-row')).toHaveCount(1);
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await page.getByLabel(t('payment.amount')).fill('100');
  await page.getByLabel(t('payment.chargeCategory')).selectOption({ index: 1 });
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(page.locator('[data-testid="lent-charge-row"][data-status="paid"]')).toHaveCount(1);
}

async function walletBalance(page: Page) {
  await tab(page, 'wallets');
  await page.locator('.wallet-row').first().getByRole('link').click();
  await expect(page.locator('[data-screen-id="S07"]')).toBeVisible();
  return page.getByTestId('balance');
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`a charge given back (${language}): cash out, net income down, owed unchanged`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);
    // S02 shows its figures once an expense exists (EP-012 checklist).
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('10');
    await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await lendAndPayCharge(page, language, 'Omar', '50');
    await expect(page.getByTestId('debt-outstanding')).toContainText('200.00');

    await page.getByTestId('charge-return-action').click();
    await expect(page.getByTestId('charge-returnable')).toContainText('50.00');
    await page.getByLabel(t('chargeReturn.amount'), { exact: false }).fill('20');
    await page.getByRole('button', { name: t('chargeReturn.review') }).click();
    await expect(page.getByTestId('charge-return-review')).toBeVisible();
    await axe(page);
    await page.getByRole('button', { name: t('chargeReturn.confirm') }).click();

    // Back on S15: what is owed is unchanged; the return is listed.
    await expect(page.getByTestId('charge-return-row')).toHaveCount(1);
    await expect(page.getByTestId('debt-outstanding')).toContainText('200.00');
    await expect(page.getByTestId('lent-charge-row')).toContainText('20.00');

    // 1,000 - 10 spent + 150 received - 20 given back.
    await expect(await walletBalance(page)).toContainText('1,120.00');
    await tab(page, 'home');
    await expect(page.getByTestId('tile-income')).toContainText('30.00');
    await expect(page.getByTestId('income-return-lines')).toContainText('50.00');
    await expect(page.getByTestId('income-return-lines')).toContainText('20.00');
    await axe(page);

    // The income figure drills down to the charge income and the return (P4).
    await page.getByTestId('tile-income').click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('day-income-returns').first()).toContainText('20.00');
    await page
      .getByRole('link', { name: new RegExp(t('history.incomeReturn')) })
      .first()
      .click();

    // Its detail: no Edit, no Link; Delete restores every figure.
    await expect(page.getByTestId('income-return-no-edit')).toBeVisible();
    await expect(page.getByRole('link', { name: t('tx.edit') })).toHaveCount(0);
    await axe(page);
    await page.getByRole('button', { name: t('chargeReturn.delete') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('chargeReturn.delete') })
      .click();
    await expect(page.getByText(t('tx.voided')).first()).toBeVisible();
    await tab(page, 'home');
    await expect(page.getByTestId('tile-income')).toContainText('50.00');
    await expect(page.getByTestId('income-return-lines')).toHaveCount(0);
    await expect(await walletBalance(page)).toContainText('1,140.00');
  });
}

test('a move to another debt’s charge restarts the return form (ADR-047)', async ({ page }) => {
  const t = (key: Key) => translate('en', key);
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  await lendAndPayCharge(page, 'en', 'Sara', '30');
  await page.getByTestId('charge-return-action').click();
  await expect(page.getByTestId('charge-returnable')).toContainText('30.00');
  const sara = page.url();
  await lendAndPayCharge(page, 'en', 'Omar', '50');
  await page.getByTestId('charge-return-action').click();
  await expect(page.getByTestId('charge-returnable')).toContainText('50.00');

  // Typed on Omar's charge, then the address moves to Sara's: the form starts again for Sara.
  await page.getByLabel(t('chargeReturn.amount'), { exact: false }).fill('25');
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, new URL(sara).hash);
  await expect(page.getByTestId('charge-returnable')).toContainText('30.00');
  await expect(page.getByLabel(t('chargeReturn.amount'), { exact: false })).toHaveValue('');
  await page.getByLabel(t('chargeReturn.amount'), { exact: false }).fill('10');
  await page.getByRole('button', { name: t('chargeReturn.review') }).click();
  await page.getByRole('button', { name: t('chargeReturn.confirm') }).click();

  // Only Sara's debt has a return.
  await expect(page.getByRole('heading', { level: 1, name: 'Sara' })).toBeVisible();
  await expect(page.getByTestId('charge-return-row')).toHaveCount(1);
  await more(page, 'debts');
  await page.getByRole('link', { name: /Omar/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Omar' })).toBeVisible();
  await expect(page.getByTestId('charge-return-row')).toHaveCount(0);
});

for (const language of ['en', 'ar'] as const) {
  test(`200% text (${language}): the return form, S15 and Home have no sideways scroll or clipped text`, async ({
    page,
  }) => {
    const t = (key: Key) => translate(language, key);
    await onboard(page, { language, opening: '1000' });
    await lendAndPayCharge(page, language, 'Omar', '50');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    const check = async (where: string) => {
      for (const width of [320, 375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const problems = await page.evaluate(() => {
          const clipped: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('main *')) {
            const style = getComputedStyle(el);
            const hides = ['hidden', 'clip'].includes(style.overflowX);
            if (el.clientWidth <= 1) continue;
            if (el.matches('input, select, textarea')) continue;
            if (hides && el.scrollWidth > el.clientWidth + 1 && style.textOverflow !== 'ellipsis') {
              clipped.push(`${el.tagName}.${el.className}: ${el.textContent?.trim().slice(0, 30)}`);
            }
          }
          const root = document.documentElement;
          return { clipped, sideways: root.scrollWidth - root.clientWidth };
        });
        expect(problems, `${where} at ${width} px`).toEqual({ clipped: [], sideways: 0 });
      }
    };
    await page.getByTestId('charge-return-action').click();
    await page.getByLabel(t('chargeReturn.amount'), { exact: false }).fill('20');
    await page.getByRole('button', { name: t('chargeReturn.review') }).click();
    await expect(page.getByTestId('charge-return-review')).toBeVisible();
    await check('return form');
    await page.getByRole('button', { name: t('chargeReturn.confirm') }).click();
    await expect(page.getByTestId('charge-return-row')).toHaveCount(1);
    await check('S15');
    await tab(page, 'home');
    await expect(page.getByTestId('income-return-lines')).toBeVisible();
    await check('Home');
  });
}
