import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-039 PR B (ADR-045): S29 events and the S04 event and tag fields, offline, in both
// languages. Linking posts nothing; the S29 net equals the S03 list filtered to the event.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

const sheet = (page: Page) => page.locator('dialog.sheet[open]');

async function expense(
  page: Page,
  language: Language,
  options: { amount: string; event?: string; tag?: string },
) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);
  await tab(page, 'add');
  await page.getByLabel(t('tx.amount')).fill(options.amount);
  await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة');
  await moreDetails(page);
  if (options.event) {
    await page.locator('main #tx-event').click();
    // The event covers today, so it is listed under "On this date" (D11); nothing is preselected.
    await expect(sheet(page).getByText(t('tx.event.onDate'))).toBeVisible();
    await sheet(page).getByRole('button', { name: options.event }).click();
    await expect(sheet(page)).toHaveCount(0);
  }
  if (options.tag) {
    await page.locator('main #tx-tags').click();
    await sheet(page).getByRole('searchbox').fill(options.tag);
    const add = sheet(page).getByTestId('tag-add');
    if (await add.isVisible()) await add.click();
    else await sheet(page).getByRole('checkbox', { name: options.tag }).click();
    await expect(page.getByTestId('tx-tag-chips')).toContainText(options.tag);
    await sheet(page)
      .getByRole('button', { name: t('tx.tags.done') })
      .click();
  }
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`EP-039 (${language}): an event with a budget, linked expenses, archive and delete`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '3000' });
    await goOffline(page);

    await more(page, 'events');
    await expect(page.getByTestId('events-empty')).toBeVisible();
    await axe(page);

    await page.locator('main a[href="/event/edit/"]').first().click();
    await page.getByLabel(t('event.name')).fill('Trip');
    await page.getByLabel(t('event.startDate')).fill('2000-01-01');
    await page.getByLabel(t('event.budget'), { exact: true }).fill('100');
    await axe(page);
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Trip', level: 1 })).toBeVisible();
    await expect(page.getByTestId('event-transactions')).toContainText(t('event.noTransactions'));

    await expense(page, language, { amount: '60', event: 'Trip', tag: 'Travel' });
    await expect(page.getByTestId('detail-event')).toContainText('Trip');
    await expect(page.getByTestId('detail-tags')).toContainText('Travel');
    await expense(page, language, { amount: '15', event: 'Trip' });
    await expense(page, language, { amount: '5' });

    await more(page, 'events');
    const row = page.locator('[data-testid="event-row"][data-event="Trip"]');
    await expect(row.getByTestId('event-net')).toContainText('75.00');
    await row.getByRole('link').first().click();
    await expect(page.getByTestId('event-net')).toContainText('75.00');
    await expect(page.getByTestId('event-left')).toContainText('25.00');
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75');
    // No refunds: no Gross and Refunds lines (as S02, S08 and S10).
    await expect(page.getByTestId('event-gross')).toHaveCount(0);
    await expect(page.getByTestId('event-category')).toHaveCount(1);
    await expect(page.getByTestId('event-transaction')).toHaveCount(2);
    await axe(page);

    // "See all" opens S03 filtered to the event: the same two records, each marked.
    await page.getByTestId('event-see-all').click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await expect(page.getByTestId('event-mark')).toHaveCount(2);

    // Archive, then the list keeps it in a closed Archived section.
    await page.goBack();
    await page.getByTestId('event-archive').click();
    await expect(page.getByTestId('event-restore')).toBeVisible();
    await more(page, 'events');
    await expect(page.getByTestId('events-archived')).toBeVisible();
    await expect(page.getByTestId('events-active')).toHaveCount(0);

    // Delete asks first, naming the count; the transactions stay, unlinked.
    await page.getByTestId('events-archived').locator('summary').click();
    await page.getByTestId('events-archived').getByRole('link').first().click();
    await page.getByTestId('event-delete').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(t('event.deleteConfirm', { n: '2' }));
    await dialog.getByRole('button', { name: t('event.delete') }).click();
    await expect(page.getByTestId('events-empty')).toBeVisible();
    await tab(page, 'transactions');
    await expect(page.getByTestId('history-row')).toHaveCount(3);
    await expect(page.getByTestId('event-mark')).toHaveCount(0);
  });
}
