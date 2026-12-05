import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, goOffline, onboard, paramOf, pickCategory, tab, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-107 PR C (ADR-046): S04 and its refund form, the S20 rule editor, S03 with its filters and
// the S20 tabs (rows 3, 20, 21 and 22 of docs/architecture/ep-107-plan.md) open offline for any
// local record, in real offline mode with no service worker (conditions T2 and T3 of the plan,
// section 6), and older `?` addresses keep working.

type Key = Parameters<typeof translate>[1];
const t = (key: Key) => translate('en', key);
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });
const s05 = (page: Page) => page.locator('[data-screen-id="S05"]');

/** The address has its parameters in the fragment, none in the query string. */
async function onFragment(page: Page, ...names: string[]) {
  await expect.poll(() => new URL(page.url()).search).toBe('');
  for (const name of names) await expect.poll(() => paramOf(page.url(), name)).not.toBeNull();
}

async function expense(page: Page, amount: string, category = 'Groceries') {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, category);
  await save(page).click();
  await expect(s05(page)).toBeVisible();
  await expect.poll(() => paramOf(page.url(), 'id')).not.toBeNull();
  return paramOf(page.url(), 'id') ?? '';
}

/** A profile with one expense of 10, made offline and never shown online (T3). */
async function offlineWithExpense(page: Page) {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  await expense(page, '10');
}

test('T3: S04 edit and duplicate open offline for an entry made offline', async ({ page }) => {
  await offlineWithExpense(page);
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(h1(page, t('tx.editTitle'))).toBeVisible();
  await onFragment(page, 'edit');
  await page.getByLabel('Amount').fill('12');
  await save(page).click();
  await expect(s05(page)).toContainText('12.00');

  await page.getByRole('link', { name: 'Duplicate', exact: true }).click();
  await expect(h1(page, t('screen.S04'))).toBeVisible();
  await onFragment(page, 'duplicate');
  await save(page).click();
  await expect(s05(page)).toBeVisible();
});

test('T3: the refund form and the edit of a refund open offline', async ({ page }) => {
  await offlineWithExpense(page);
  await page.getByRole('link', { name: 'Refund', exact: true }).click();
  await expect(page.getByTestId('refund-original')).toBeVisible();
  await onFragment(page, 'type', 'of');
  await page.getByLabel('Amount').fill('2');
  await save(page).click();
  await expect(s05(page)).toContainText('2.00');
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(h1(page, t('refund.editTitle'))).toBeVisible();
  await onFragment(page, 'edit');
  await page.getByLabel('Amount').fill('3');
  await save(page).click();
  await expect(s05(page)).toContainText('3.00');
});

test('T3: Make recurring and the rule editor open offline', async ({ page }) => {
  await offlineWithExpense(page);
  await page.getByRole('link', { name: t('rec.make') }).click();
  await expect(h1(page, t('rec.newTitle'))).toBeVisible();
  await onFragment(page, 'entry');
  await page.getByLabel('Title').fill('Weekly shop');
  await save(page).click();
  await expect(page.getByTestId('rule-detail')).toBeVisible();
  await page.getByRole('link', { name: t('rec.edit'), exact: true }).click();
  await expect(h1(page, t('rec.editTitle'))).toBeVisible();
  await onFragment(page, 'id');
  await expect(page.getByLabel('Title')).toHaveValue('Weekly shop');
});

test('T3: a drill-down from Home and a filter within S03 work offline', async ({ page }) => {
  await offlineWithExpense(page);
  await tab(page, 'home');
  await page.getByTestId('tile-expense').click();
  await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
  await onFragment(page, 'type', 'from', 'to');
  await expect(page.getByTestId('history-row').first()).toBeVisible();
  await page.getByRole('button', { name: /Filters/ }).click();
  const sheet = page.locator('[data-screen-id="S19"]');
  await sheet.getByRole('checkbox', { name: 'Expense', exact: true }).uncheck();
  await sheet.getByRole('checkbox', { name: 'Refund', exact: true }).uncheck();
  await sheet.getByRole('checkbox', { name: 'Income', exact: true }).check();
  await sheet.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await expect.poll(() => paramOf(page.url(), 'type')).toBe('income');
});

test('T2: the S20 tabs work offline', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  await more(page, 'recurring');
  await page.getByRole('tab', { name: 'Upcoming' }).click();
  await expect(page.getByRole('radio', { name: 'Next 7 days' })).toBeVisible();
  await onFragment(page, 'tab');
  await page.getByRole('tab', { name: 'Calendar' }).click();
  await expect(page.getByTestId('calendar')).toBeVisible();
  await onFragment(page, 'tab');
  await page.getByRole('tab', { name: 'Rules' }).click();
  await expect(page.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => new URL(page.url()).hash).toBe('');
});

test('Home quick actions open S04 with their type offline', async ({ page }) => {
  await onboard(page, { opening: '1000' });
  await expense(page, '10');
  await goOffline(page);
  for (const [action, type] of [
    ['Income', 'Income'],
    ['Transfer', 'Transfer'],
    ['Expense', 'Expense'],
  ] as const) {
    await tab(page, 'home');
    await page.locator(`.quick-action[data-action="${action.toLowerCase()}"]`).click();
    await expect(page.getByRole('radio', { name: type })).toHaveAttribute('aria-checked', 'true');
    await onFragment(page, 'type');
  }
});

test.describe('full page loads', () => {
  // Playwright's WebKit drops the app's storage on a full page load (EP-010).
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit drops storage on a full load');

  /** Opens `address` by a full load and checks it is rewritten to the fragment in place. */
  async function opensRewritten(page: Page, address: string, shown: () => Promise<void>) {
    await page.goto(address);
    await shown();
    const query = address.split('?')[1] ?? '';
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await expect
      .poll(() => new URLSearchParams(new URL(page.url()).hash.slice(1)).toString())
      .toBe(new URLSearchParams(query).toString());
  }

  test('older S04 addresses open their form, rewritten in place', async ({ page }) => {
    await onboard(page, { opening: '1000' });
    const id = await expense(page, '10');
    await opensRewritten(page, `/add/?edit=transaction:${id}`, () =>
      expect(page.getByLabel('Amount')).toHaveValue('10.00'),
    );
    await opensRewritten(page, `/add/?type=refund&of=${id}`, () =>
      expect(page.getByTestId('refund-original')).toContainText('Groceries'),
    );
    await opensRewritten(page, '/add/?type=income', () =>
      expect(page.getByRole('radio', { name: 'Income' })).toHaveAttribute('aria-checked', 'true'),
    );
  });

  test('older rule editor, S03 and S20 addresses open, rewritten in place', async ({ page }) => {
    await onboard(page, { opening: '1000' });
    await more(page, 'recurring');
    await page.getByRole('link', { name: 'Add recurring rule' }).click();
    await page.getByLabel('Title').fill('Rent');
    await page.getByLabel('Amount').fill('100');
    await pickCategory(page, 'Groceries', 'rule-category');
    await save(page).click();
    await expect(page.getByTestId('rule-detail')).toBeVisible();
    const rule = paramOf(page.url(), 'id') ?? '';
    await opensRewritten(page, `/recurring/edit/?id=${rule}`, () =>
      expect(page.getByLabel('Title')).toHaveValue('Rent'),
    );
    await opensRewritten(page, '/more/transactions/?type=income', () =>
      expect(page.getByTestId('history-empty')).toBeVisible(),
    );
    await opensRewritten(page, '/more/recurring/?tab=upcoming', () =>
      expect(page.getByRole('tab', { name: 'Upcoming' })).toHaveAttribute('aria-selected', 'true'),
    );
  });

  test('a malformed reference shows not found, never an empty form', async ({ page }) => {
    await onboard(page, { opening: '1000' });
    for (const [address, message] of [
      ['/add/#edit=transaction:bad', 'tx.error.notFound'],
      ['/add/#edit=refund:bad', 'tx.error.notFound'],
      ['/add/#duplicate=transfer:bad', 'tx.error.notFound'],
      ['/add/#occurrence=bad', 'tx.error.notFound'],
      ['/add/#template=bad', 'tx.error.notFound'],
      ['/add/#type=refund&of=bad', 'tx.error.notFound'],
      ['/recurring/edit/#id=bad', 'rec.error.notFound'],
      ['/recurring/edit/#entry=transaction:bad', 'rec.error.notFound'],
      ['/recurring/edit/#template=bad', 'rec.error.notFound'],
    ] as const) {
      await page.goto(address);
      await expect(page.getByTestId('record-not-found')).toContainText(t(message));
    }
    await page
      .getByTestId('record-not-found')
      .getByRole('link', { name: t('screen.S20') })
      .click();
    await expect(page.locator('[data-screen-id="S20"]')).toBeVisible();
  });

  test('an unknown record shows its error, as before', async ({ page }) => {
    await onboard(page, { opening: '1000' });
    const unknown = '01a24000-0000-7000-8000-000000000000';
    await page.goto(`/add/#edit=transaction:${unknown}`);
    await expect(page.locator('main [role="alert"]')).toContainText(t('tx.error.notFound'));
    await page.goto(`/recurring/edit/#id=${unknown}`);
    await expect(page.locator('main [role="alert"]')).toContainText(t('rec.error.notFound'));
  });
});
