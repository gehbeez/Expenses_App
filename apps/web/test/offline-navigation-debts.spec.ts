import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, goOffline, onboard, paramOf, pickCategory, tab, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-107 PR B1 (ADR-046): S15 debts and the EP-038 screens (rows 4 to 10) open offline for any
// local debt, in real offline mode with no service worker (conditions T2 and T3 of the plan,
// docs/architecture/ep-107-plan.md, section 6), and older `?id=` addresses keep working.

type Key = Parameters<typeof translate>[1];
const t = (key: Key) => translate('en', key);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const notFound = (page: Page) => page.getByTestId('record-not-found');
const row = (page: Page, name: string) =>
  page.locator(`[data-testid="debt-row"][data-counterparty="${name}"] a`);

async function payable(page: Page, name: string, amount: string) {
  await more(page, 'debts');
  await page.getByRole('link', { name: t('debt.add') }).click();
  await page.getByRole('radio', { name: t('debt.direction.payable') }).check();
  await page.getByLabel(t('debt.counterpartyName')).fill(name);
  await page.getByLabel(t('debt.amount')).fill(amount);
  await page.getByRole('button', { name: t('debt.save') }).click();
  await expect(heading(page, name)).toBeVisible();
}

async function open(page: Page, name: string) {
  await more(page, 'debts');
  await row(page, name).click();
  await expect(heading(page, name)).toBeVisible();
}

test('links to debts and their screens use the fragment', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await payable(page, 'Ali', '300');
  expect(new URL(page.url()).hash).toMatch(/^#id=/);
  expect(new URL(page.url()).search).toBe('');
  const id = paramOf(page.url(), 'id');
  for (const [name, path] of [
    [t('debt.pay'), '/debt/pay/'],
    [t('inst.settleEarly'), '/debt/settle/'],
    [t('inst.addSchedule'), '/debt/schedule/'],
    [t('charge.title'), '/debt/charge/'],
    [t('debt.edit'), '/debt/edit/'],
  ] as const) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute(
      'href',
      `${path}#id=${id}`,
    );
  }
  await more(page, 'debts');
  await expect(page.getByRole('link', { name: t('inst.buy') })).toHaveAttribute(
    'href',
    '/debt/installments/',
  );
});

test('T3: debts made offline open, move back and forward, and take a payment offline', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  await payable(page, 'Ali', '300');
  await payable(page, 'Sara', '500');
  await open(page, 'Ali');
  await open(page, 'Sara');
  // History: … Ali, More, Debts, Sara.
  await page.goBack();
  await page.goBack();
  await page.goBack();
  await expect(heading(page, 'Ali')).toBeVisible();
  await page.goForward();
  await page.goForward();
  await page.goForward();
  await expect(heading(page, 'Sara')).toBeVisible();
  // Each of Sara's screens, never opened before, offline.
  for (const [name, title] of [
    [t('inst.settleEarly'), t('settle.title')],
    [t('inst.addSchedule'), t('inst.scheduleTitle')],
    [t('charge.title'), t('charge.title')],
    [t('debt.edit'), t('debt.edit')],
  ] as const) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(heading(page, title)).toBeVisible();
    await page.goBack();
    await expect(heading(page, 'Sara')).toBeVisible();
  }
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await page.getByLabel(t('payment.wallet')).selectOption({ index: 1 });
  await page.getByLabel(t('payment.amount')).fill('120');
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(heading(page, 'Sara')).toBeVisible();
  await expect(page.getByTestId('debt-outstanding')).toContainText('380.00');
  await open(page, 'Ali');
  await expect(page.getByTestId('debt-outstanding')).toContainText('300.00');
});

test('T2: after one debt was opened online, another and its forms open offline', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await payable(page, 'Ali', '300');
  await payable(page, 'Sara', '500');
  await open(page, 'Ali');
  await goOffline(page);
  await open(page, 'Sara');
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await expect(page.getByTestId('payment-owed')).toContainText('Sara');
  await page.goBack();
  await open(page, 'Ali');
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await expect(page.getByTestId('payment-owed')).toContainText('Ali');
});

test('offline: S04 hands a new expense to Buy in installments', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  await tab(page, 'add');
  await page.getByLabel('Amount').fill('900');
  await pickCategory(page, 'Groceries');
  await page.getByRole('link', { name: t('inst.buy') }).click();
  await expect(heading(page, t('inst.title'))).toBeVisible();
  await expect(page.getByLabel(t('inst.price'))).toHaveValue('900');
  expect(new URL(page.url()).hash).toMatch(/amount=900/);
});

test.describe('full page loads', () => {
  // Playwright's WebKit drops the app's storage on a full page load (EP-010).
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit drops storage on a full load');

  test('older ?id= addresses open their debt and its payment, rewritten in place', async ({
    page,
  }) => {
    await onboard(page, { opening: '1000' });
    await payable(page, 'Ali', '300');
    const id = paramOf(page.url(), 'id') ?? '';
    await page.goto(`/debt/?id=${id}`);
    await expect(heading(page, 'Ali')).toBeVisible();
    await expect.poll(() => new URL(page.url()).hash).toBe(`#id=${id}`);
    expect(new URL(page.url()).search).toBe('');
    await page.goto(`/debt/pay/?id=${id}`);
    await expect(page.getByTestId('payment-owed')).toContainText('Ali');
    await expect.poll(() => new URL(page.url()).hash).toBe(`#id=${id}`);
  });

  test('a malformed or unknown debt id shows not found, with a way to the list', async ({
    page,
  }) => {
    await onboard(page, { opening: '1000' });
    for (const address of [
      '/debt/#id=not-an-id',
      '/debt/#id=01a24000-0000-7000-8000-000000000000',
      '/debt/',
      '/debt/pay/#id=bad',
      '/debt/settle/',
      '/debt/charge/#id=bad',
      '/debt/schedule/#id=bad',
      '/debt/edit/#id=bad',
    ]) {
      await page.goto(address);
      await expect(notFound(page)).toContainText(t('debt.error.notFound'));
    }
    await notFound(page)
      .getByRole('link', { name: t('screen.S15') })
      .click();
    await expect(page.locator('[data-screen-id="S15"]')).toBeVisible();
  });
});
