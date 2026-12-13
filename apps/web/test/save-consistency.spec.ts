import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  ORIGIN,
  expect,
  goOffline,
  moreDetails,
  onboard,
  pickCategory,
  tab,
  test,
} from './fixtures.ts';
import { more } from './routes.ts';

// EP-115: saving one entry after another on S04 saves each one (F1), and a transaction saved
// while one of its details could not be saved opens on S05 naming that detail, never as a
// failed save (F2). Stored rows and totals are checked on S03 and S29.

const sheet = (page: Page) => page.locator('dialog.sheet[open]');

async function addEvent(page: Page, name: string) {
  await more(page, 'events');
  await page.locator('main a[href="/event/edit/"]').first().click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Start date').fill('2000-01-01');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

async function fillExpense(page: Page, amount: string, event?: string, tag?: string) {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, 'Groceries');
  if (event) {
    await moreDetails(page);
    await page.locator('main #tx-event').click();
    await sheet(page).getByRole('button', { name: event }).click();
    await expect(sheet(page)).toHaveCount(0);
  }
  if (tag) {
    await page.locator('main #tx-tags').click();
    await sheet(page).getByRole('searchbox').fill(tag);
    await sheet(page).getByTestId('tag-add').click();
    await expect(page.getByTestId('tx-tag-chips')).toContainText(tag);
    await sheet(page).getByRole('button', { name: 'Done' }).click();
  }
}

async function save(page: Page) {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
}

test('EP-115 F1: entries saved one right after another are each saved once', async ({ page }) => {
  await onboard(page, { opening: '3000' });
  await goOffline(page);
  await addEvent(page, 'Trip');
  // As in the EP-039 test that showed the defect: an entry with an event and a tag, one with
  // the event, then plain ones, each started as soon as the last one's S05 shows.
  const amounts = ['11', '13', '12', '14'];
  for (const [i, amount] of amounts.entries()) {
    await fillExpense(page, amount, i < 2 ? 'Trip' : undefined, i === 0 ? 'Travel' : undefined);
    await save(page);
    // A refused save would leave S04 with its error instead of opening S05.
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
    await expect(page.getByTestId('detail-amount')).toContainText(`${amount}.00`);
  }
  await tab(page, 'transactions');
  await expect(page.getByTestId('history-row')).toHaveCount(amounts.length);
  // The event counts its two linked entries once each: 11 + 13.
  await more(page, 'events');
  await expect(
    page.locator('[data-testid="event-row"][data-event="Trip"]').getByTestId('event-net'),
  ).toContainText('24.00');
});

test('EP-115 F2: a detail that cannot be saved is named on S05; the transaction is saved once', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit here gives each tab its own storage.');
  await onboard(page, { opening: '3000' });
  await addEvent(page, 'Trip');
  await fillExpense(page, '25', 'Trip');

  // Another tab deletes the event while this form is open.
  const other = await context.newPage();
  await other.goto(`${ORIGIN}/`);
  await more(other, 'events');
  await other
    .locator('[data-testid="event-row"][data-event="Trip"]')
    .getByRole('link')
    .first()
    .click();
  await other.getByTestId('event-delete').click();
  await other.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(other.getByTestId('events-empty')).toBeVisible();
  await other.close();

  await save(page);
  // The expense is saved: S05 opens, and says the event was not saved.
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await expect(page.getByTestId('detail-amount')).toContainText('25.00');
  const notice = page.getByTestId('unsaved-links');
  await expect(notice).toContainText('some of its details are not: event');
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  // Try again cannot link a deleted event: it says so, and records nothing more.
  await page.getByTestId('unsaved-links-retry').click();
  await expect(page.getByTestId('unsaved-links-failed')).toBeVisible();
  await tab(page, 'transactions');
  await expect(page.getByTestId('history-row')).toHaveCount(1);
  await expect(page.getByTestId('event-mark')).toHaveCount(0);
});
