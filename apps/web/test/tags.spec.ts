import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, goOffline, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-039 PR B (ADR-045): S30 tags, offline, in both languages. A tag is a label: adding,
// renaming or deleting one changes no amount or balance.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`EP-039 (${language}): add, use, rename and delete a tag`, async ({ page }) => {
    await onboard(page, { language, opening: '3000' });
    await goOffline(page);

    await more(page, 'tags');
    await expect(page.getByTestId('tags-empty')).toBeVisible();
    await axe(page);
    await page.getByRole('button', { name: t('tag.emptyAction') }).click();
    await page.getByLabel(t('tag.name')).fill('Travel');
    await page.getByRole('button', { name: t('tag.add') }).click();
    await page.getByRole('button', { name: t('tag.add') }).click();
    await page.getByLabel(t('tag.name')).fill('Work');
    await page
      .getByTestId('tag-form')
      .getByRole('button', { name: t('tag.add') })
      .click();
    await expect(page.getByTestId('tag-row')).toHaveCount(2);
    await axe(page);

    // Tag an expense from S04: the existing tag is a check box in the picker (B1).
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill('40');
    await pickCategory(page, language === 'en' ? 'Groceries' : 'البقالة');
    await moreDetails(page);
    await page.locator('main #tx-tags').click();
    const sheet = page.locator('dialog.sheet[open]');
    await sheet.getByRole('checkbox', { name: 'Travel' }).click();
    await expect(sheet.getByRole('checkbox', { name: 'Travel' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await sheet.getByRole('button', { name: t('tx.tags.done') }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByTestId('detail-tags')).toContainText('Travel');

    await more(page, 'tags');
    const travel = page.locator('[data-testid="tag-row"][data-tag="Travel"]');
    await expect(travel.getByTestId('tag-count')).toHaveText(t('tag.count', { n: '1' }));

    // A rename onto a name in use is refused, with a message.
    await travel.getByLabel(t('tag.actionsFor', { name: 'Travel' })).click();
    await travel.getByRole('button', { name: t('tag.rename') }).click();
    const form = page.getByTestId('tag-form');
    await form.getByLabel(t('tag.name')).fill('work');
    await form.getByRole('button', { name: t('common.save') }).click();
    await expect(form.getByRole('alert')).toHaveText(t('tag.error.nameInUse'));
    await form.getByLabel(t('tag.name')).fill('Trips');
    await form.getByRole('button', { name: t('common.save') }).click();
    const trips = page.locator('[data-testid="tag-row"][data-tag="Trips"]');
    await expect(trips).toBeVisible();

    // A tap opens S03 filtered to the tag.
    await trips.getByRole('link').click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('history-row')).toHaveCount(1);

    // Delete asks first and names the count; the transaction stays.
    await more(page, 'tags');
    await trips.getByLabel(t('tag.actionsFor', { name: 'Trips' })).click();
    await trips.getByRole('button', { name: t('tag.delete') }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(t('tag.deleteConfirm', { name: 'Trips', n: '1' }));
    await dialog.getByRole('button', { name: t('tag.delete') }).click();
    await expect(page.getByTestId('tag-row')).toHaveCount(1);
    await tab(page, 'transactions');
    await expect(page.getByTestId('history-row')).toHaveCount(1);
  });
}
