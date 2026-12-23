import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, moreDetails, onboard, pickCategory, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// Batch 14 PR 14-5: S25 Events & Trips (EP-061) and S26 price analytics (EP-062), offline, in both
// languages. S25's figures equal S29's and open S03 on the records they count; S26 compares one
// product in one currency and unit, cheapest merchant first. Both are read only.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

/** No sideways scroll on a 320 px phone (EP-069, D3). */
async function fitsPhone(page: Page) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 800 });
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
  if (size) await page.setViewportSize(size);
}

const sheet = (page: Page) => page.locator('dialog.sheet[open]');
const groceries = { en: 'Groceries', ar: 'البقالة' } as const;

for (const language of ['en', 'ar'] as const satisfies readonly Language[]) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  /** S04: an expense, linked to an event or at a merchant. */
  async function expense(page: Page, amount: string, link: { event?: string; merchant?: string }) {
    await tab(page, 'add');
    await page.getByLabel(t('tx.amount')).fill(amount);
    await pickCategory(page, groceries[language]);
    await moreDetails(page);
    if (link.event) {
      await page.locator('main #tx-event').click();
      await sheet(page).getByRole('button', { name: link.event }).click();
      await expect(sheet(page)).toHaveCount(0);
    }
    if (link.merchant) {
      await page.locator('main #tx-merchant').click();
      await sheet(page).getByRole('searchbox').fill(link.merchant);
      const add = sheet(page).getByRole('button', {
        name: t('merchant.addNamed', { name: link.merchant }),
      });
      if (await add.isVisible()) await add.click();
      else await sheet(page).getByRole('button', { name: link.merchant, exact: true }).click();
      await expect(sheet(page)).toHaveCount(0);
    }
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  }

  /** S18 from S05: one item of Rice, `quantity` kg at `price` a kg, confirmed. */
  async function riceReceipt(page: Page, quantity: string, price: string, first: boolean) {
    await page.getByRole('link', { name: t('receipt.add'), exact: true }).click();
    await expect(page.locator('[data-screen-id="S18"]')).toBeVisible();
    await page.locator('#receipt-description-0').fill('Rice');
    await page.locator('main #receipt-product-0').click();
    await sheet(page)
      .getByRole('button', {
        name: first ? t('product.addNamed', { name: 'Rice' }) : 'Rice',
        exact: true,
      })
      .click();
    await expect(page.locator('main #receipt-product-0')).toContainText('Rice');
    await page.locator('#receipt-quantity-0').fill(quantity);
    await page.locator('#receipt-unit-0').fill('kg');
    await page.locator('#receipt-unitPrice-0').fill(price);
    await expect(page.getByTestId('receipt-left')).toHaveText(t('receipt.done'));
    await page.getByRole('button', { name: t('receipt.confirm') }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('receipt.confirm') })
      .click();
    await expect(page.getByTestId('receipt-card-state')).toHaveText(t('receipt.state.confirmed'));
  }

  test(`S25 (${language}): events side by side, each figure opening its records`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '3000' });
    await goOffline(page);

    await more(page, 'event-overview');
    await expect(page.locator('[data-screen-id="S25"]')).toBeVisible();
    await expect(page.getByTestId('ev-dash-empty')).toBeVisible();
    await axe(page);

    await more(page, 'events');
    await page.locator('main a[href="/event/edit/"]').first().click();
    await page.getByLabel(t('event.name')).fill('Trip');
    await page.getByLabel(t('event.startDate')).fill('2000-01-01');
    await page.getByLabel(t('event.budget'), { exact: true }).fill('100');
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Trip', level: 1 })).toBeVisible();
    await expense(page, '60', { event: 'Trip' });
    await expense(page, '15', { event: 'Trip' });
    await expense(page, '5', {});

    await more(page, 'event-overview');
    await expect(page.getByTestId('ev-dash-net')).toContainText('75.00');
    const row = page.getByTestId('ev-dash-event');
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId('ev-dash-event-net')).toContainText('75.00');
    await expect(row.getByTestId('event-left')).toContainText('25.00');
    await expect(page.getByTestId('ev-dash-category')).toHaveCount(1);
    await axe(page);
    await fitsPhone(page);

    // The net opens S03 on the event's two records; the unlinked expense is not among them.
    await page.getByTestId('ev-dash-see-all').click();
    await expect(page.locator('[data-screen-id="S03"]')).toBeVisible();
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await page.goBack();
    await page.getByTestId('ev-dash-category').getByRole('link').click();
    await expect(page.getByTestId('history-row')).toHaveCount(2);
    await page.goBack();
    // The event's name opens S29, with the same net.
    await row.getByRole('link', { name: 'Trip' }).click();
    await expect(page.getByTestId('event-net')).toContainText('75.00');
  });

  test(`S26 (${language}): one product per unit, the lowest price at each merchant`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '1000' });
    await goOffline(page);

    await more(page, 'price-overview');
    await expect(page.locator('[data-screen-id="S26"]')).toBeVisible();
    await expect(page.getByTestId('price-dash-empty')).toBeVisible();
    await axe(page);

    // Corner Shop: 2 kg at 35.00; Big Store: 2 kg at 30.00.
    await expense(page, '70', { merchant: 'Corner Shop' });
    await riceReceipt(page, '2', '35', true);
    await expense(page, '60', { merchant: 'Big Store' });
    await riceReceipt(page, '2', '30', false);

    await more(page, 'price-overview');
    const card = page.getByTestId('price-dash-row');
    await expect(card).toHaveCount(1);
    await expect(card.getByTestId('price-dash-latest')).toContainText('30.00');
    await expect(card.getByTestId('price-dash-lowest')).toContainText('30.00');
    await expect(card.getByTestId('price-dash-change')).toContainText('5.00');
    const merchants = card.getByTestId('price-dash-merchant');
    await expect(merchants).toHaveCount(2);
    await expect(merchants.first()).toContainText('Big Store');
    await expect(merchants.first().getByTestId('price-dash-merchant-lowest')).toContainText(
      '30.00',
    );
    await expect(merchants.nth(1)).toContainText('Corner Shop');
    await axe(page);
    await fitsPhone(page);

    // The product's name opens S32, showing the same lowest price.
    await card.getByRole('link', { name: 'Rice' }).click();
    await expect(page.getByTestId('price-lowest')).toContainText('30.00');
  });
}
