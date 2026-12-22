import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, paramOf, test } from './fixtures.ts';
import { more, tab } from './routes.ts';

// EP-043 PR D (owner, 2026-12-22): S34 Investments, a gold holding, its buy and sell form, and
// S07's Investment section, offline and in both languages. Trades move the wallet only, never as
// income or expense; a missing price is "Valuation unavailable", never zero; a tracked wallet
// leaves Available cash and shows on the Investment line. ADR-047 cases check what is stored.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** Holdings, trades and prices as stored, and the ledger's size. */
async function stored(page: Page) {
  return page.evaluate(async () => {
    const profile = String(window.localStorage.getItem('ep.activeProfileId'));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(`expense-planner-${profile}`);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('cannot open'));
    });
    const all = (store: string) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result as Record<string, unknown>[]);
        request.onerror = () => reject(new Error(store));
      });
    const holdings = await all('holdings');
    const name = Object.fromEntries(holdings.map((h) => [String(h.id), String(h.name)]));
    const state = (r: Record<string, unknown>) =>
      [
        `v${String(r.version)}`,
        r.deletedAt ? 'deleted' : '',
        String((r.status as string | undefined) ?? ''),
      ]
        .filter((s) => s !== '')
        .join(' ');
    const result = {
      holdings: holdings.map((h) => `${String(h.name)} ${state(h)}`).sort(),
      trades: (await all('holding_trades'))
        .map(
          (tr) =>
            `${name[String(tr.holdingId)] ?? '?'} ${String(tr.side)} ${String(tr.grams)} ${String(tr.amountMinor)} ${state(tr)}`,
        )
        .sort(),
      prices: (await all('holding_prices'))
        .map((p) => `${String(p.form)} ${String(p.priceMinor)} ${state(p)}`)
        .sort(),
      entries: (await all('ledgerEntries')).length,
    };
    db.close();
    return result;
  });
}

for (const language of ['en', 'ar'] as const satisfies readonly Language[]) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  /** S34: buys `weight` g of 24 karat gold of `form` for `price`, from the only wallet. */
  async function buyGold(
    page: Page,
    name: string,
    form: 'bar' | 'coin',
    weight: string,
    price: string,
  ) {
    await more(page, 'investments');
    await expect(page.locator('[data-screen-id="S34"]')).toBeVisible();
    await page
      .getByRole('link', { name: t('inv.buyGold') })
      .first()
      .click();
    await expect(h1(page, t('inv.buyTitle'))).toBeVisible();
    await page.locator('#trade-name').fill(name);
    await page.getByRole('radio', { name: t(`inv.form.${form}`) }).click();
    await page.locator('#trade-weight').fill(weight);
    await page.locator('#trade-price').fill(price);
    await expect(page.getByTestId('preview-cash')).not.toHaveText('—');
    await page.getByRole('button', { name: t('inv.save.buy') }).click();
    await expect(h1(page, name)).toBeVisible();
  }

  async function addPrice(page: Page, price: string) {
    await page
      .getByRole('button', { name: t('inv.addPrice'), exact: true })
      .first()
      .click();
    await page.locator('#price-amount').fill(price);
    await page
      .getByTestId('price-form')
      .getByRole('button', { name: t('inv.addPrice'), exact: true })
      .click();
    await expect(page.getByTestId('price-form')).toHaveCount(0);
  }

  test(`EP-043 (${language}): buy, value and sell gold offline; the wallet moves, no income`, async ({
    page,
  }) => {
    await onboard(page, { language, opening: '10000' });
    await goOffline(page);
    await more(page, 'investments');
    await expect(page.getByTestId('investments-empty')).toBeVisible();
    await axe(page);

    await buyGold(page, 'Bars', 'bar', '10', '2500');
    await expect(page.getByTestId('holding-grams')).toContainText('10');
    await expect(page.getByTestId('holding-cost')).toContainText('2,500.00');
    // No price: no value, said so, never zero.
    await expect(page.getByTestId('holding-value')).toHaveCount(0);
    await expect(page.getByTestId('holding-status')).toHaveText(t('inv.status.unavailable'));
    await axe(page);

    await addPrice(page, '300');
    await expect(page.getByTestId('holding-value')).toContainText('3,000.00');
    await expect(page.getByTestId('holding-unrealized')).toContainText('500.00');
    await expect(page.getByTestId('holding-status')).toHaveAttribute('data-status', 'recent');

    // Sell 4 g for 1,300: cost removed 1,000 at the average, gain 300 shown apart.
    await page.getByTestId('holding-sell').click();
    await expect(h1(page, t('inv.sellTitle'))).toBeVisible();
    await page.locator('#trade-weight').fill('4');
    await page.locator('#trade-gross').fill('1300');
    await expect(page.getByTestId('preview-cost-removed')).toContainText('1,000.00');
    await expect(page.getByTestId('preview-realized')).toContainText('300.00');
    await expect(page.getByTestId('preview-held-after')).toContainText('6');
    await axe(page);
    await page.getByRole('button', { name: t('inv.save.sell') }).click();
    await expect(h1(page, 'Bars')).toBeVisible();
    await expect(page.getByTestId('holding-realized')).toContainText('300.00');
    await expect(page.getByTestId('holding-cost')).toContainText('1,500.00');
    // The sale went back to the holding, so Back leaves it: the holding is in the history once.
    await page.goBack();
    await expect(page.locator('[data-screen-id="S34"]')).toBeVisible();

    // S34 totals.
    await more(page, 'investments');
    await expect(page.getByTestId('gold-total-cost')).toContainText('1,500.00');
    await expect(page.getByTestId('gold-total-value')).toContainText('1,800.00');
    await expect(page.getByTestId('gold-total-incomplete')).toHaveCount(0);

    // The wallet moved by the trades only: 10,000 - 2,500 + 1,300. S07's trade rows open it.
    await tab(page, 'wallets');
    await expect(page.locator('.wallet-row').first()).toContainText('8,800.00');
    await page.locator('.wallet-row').first().click();
    await page.locator('[data-kind="holdingBuy"] a').first().click();
    await expect(h1(page, 'Bars')).toBeVisible();
  });
}

const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);

test('EP-043: two holdings, one priced, show incomplete totals', async ({ page }) => {
  await onboard(page, { opening: '10000' });
  await goOffline(page);
  await more(page, 'investments');
  await page
    .getByRole('link', { name: t('inv.buyGold') })
    .first()
    .click();
  await page.locator('#trade-name').fill('Bars');
  await page.locator('#trade-weight').fill('10');
  await page.locator('#trade-price').fill('2500');
  await page.getByRole('button', { name: t('inv.save.buy') }).click();
  await expect(h1(page, 'Bars')).toBeVisible();
  await page
    .getByRole('button', { name: t('inv.addPrice'), exact: true })
    .first()
    .click();
  await page.locator('#price-amount').fill('300');
  await page
    .getByTestId('price-form')
    .getByRole('button', { name: t('inv.addPrice') })
    .click();
  await more(page, 'investments');
  await page
    .getByRole('link', { name: t('inv.buyGold') })
    .first()
    .click();
  await page.locator('#trade-name').fill('Coins');
  await page.getByRole('radio', { name: t('inv.form.coin') }).click();
  await page.locator('#trade-purity').fill('22');
  await page.locator('#trade-weight').fill('2');
  await page.locator('#trade-price').fill('500');
  await page.getByRole('button', { name: t('inv.save.buy') }).click();
  await expect(h1(page, 'Coins')).toBeVisible();
  await more(page, 'investments');
  await expect(page.getByTestId('gold-total-incomplete')).toContainText('1 of 2');
  await expect(page.getByTestId('gold-total-cost')).toContainText('3,000.00');
  await expect(page.getByTestId('gold-total-value')).toContainText('3,000.00');
  await expect(page.getByTestId('gold-total-unrealized')).toContainText('500.00');
});

test('EP-043: track a foreign-currency wallet; Investment line, not Available cash', async ({
  page,
}) => {
  await onboard(page, { opening: '1000' });
  await goOffline(page);
  await tab(page, 'wallets');
  await page.locator('a[href="/wallets/new/"]').click();
  await page.locator('#wallet-name').fill('Broker');
  await page.locator('#wallet-type').selectOption('bank');
  await page.locator('#wallet-currency').selectOption('USD');
  await page.locator('#wallet-opening').fill('500');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByTestId('balance')).toBeVisible();
  const section = page.getByTestId('investment-section');
  await expect(section).toHaveAttribute('data-tracking', 'false');
  await page.getByTestId('investment-start').click();
  await expect(page.getByTestId('investment-warning')).toBeVisible();
  await page.locator('#investment-opening').fill('1875');
  await page.getByRole('button', { name: t('inv.track.confirm') }).click();
  await expect(section).toHaveAttribute('data-tracking', 'true');
  await expect(page.getByTestId('investment-cost')).toContainText('1,875.00');
  // No rate yet: no value, with a way to add one.
  await expect(page.getByTestId('investment-value')).toHaveCount(0);
  await expect(page.getByTestId('investment-status')).toHaveAttribute('data-status', 'unavailable');
  await expect(
    page.getByTestId('investment-status').getByRole('link', { name: t('inv.addRate') }),
  ).toBeVisible();
  await axe(page);

  // Buy opens S04's transfer into this wallet.
  await page.getByTestId('investment-buy').click();
  await expect(page.locator('[data-screen-id="S04"]')).toBeVisible();
  expect(paramOf(page.url(), 'to')).not.toBeNull();

  // S06: the USD wallet counts once, on the Investment line.
  await tab(page, 'wallets');
  await expect(page.getByTestId('total-investment')).toContainText('500.00');
  await more(page, 'investments');
  await expect(page.getByTestId('inv-wallet-row')).toHaveCount(1);
  await expect(page.getByTestId('wallet-inv-total-incomplete')).toContainText('0 of 1');
});

// ADR-047: a holding's actions follow the holding shown.
async function twoHoldings(page: Page): Promise<Record<string, string>> {
  await onboard(page, { opening: '10000' });
  const hrefs: Record<string, string> = {};
  for (const [name, form] of [
    ['Bars', 'bar'],
    ['Coins', 'coin'],
  ] as const) {
    await more(page, 'investments');
    await page
      .getByRole('link', { name: t('inv.buyGold') })
      .first()
      .click();
    await page.locator('#trade-name').fill(name);
    await page.getByRole('radio', { name: t(`inv.form.${form}`) }).click();
    await page.locator('#trade-weight').fill('10');
    await page.locator('#trade-price').fill('2500');
    await page.getByRole('button', { name: t('inv.save.buy') }).click();
    await expect(h1(page, name)).toBeVisible();
    await page
      .getByRole('button', { name: t('inv.addPrice'), exact: true })
      .first()
      .click();
    await page.locator('#price-amount').fill('300');
    await page
      .getByTestId('price-form')
      .getByRole('button', { name: t('inv.addPrice') })
      .click();
    await expect(page.getByTestId('price-row')).toHaveCount(1);
    const url = new URL(page.url());
    hrefs[name] = `${url.pathname}${url.hash}`;
  }
  return hrefs;
}

const push = (page: Page, href: string) =>
  page.evaluate((to) => {
    (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push(to);
  }, href);

type Move = 'link' | 'back' | 'address' | 'legacy';
const MOVES: Move[] = ['link', 'back', 'address', 'legacy'];

async function moveTo(page: Page, move: Move, to: string, name: string) {
  if (move === 'link') await push(page, to);
  if (move === 'back') await page.goBack();
  if (move === 'address') {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, new URL(to, 'http://localhost').hash);
  }
  if (move === 'legacy') {
    const { pathname, hash } = new URL(to, 'http://localhost');
    await push(page, `${pathname}?${hash.slice(1)}`);
  }
  await expect(h1(page, name)).toBeVisible();
}

const OPENERS: Record<
  string,
  { open: (page: Page) => Promise<void>; shown: (p: Page) => Locator }
> = {
  'void trade': {
    open: (page) =>
      page
        .getByTestId('trade-row')
        .first()
        .getByRole('button', { name: t('inv.trade.void') })
        .click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  'delete price': {
    open: (page) =>
      page
        .getByTestId('price-row')
        .getByRole('button', { name: t('inv.priceDelete') })
        .click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  'typed price': {
    open: async (page) => {
      await page
        .getByRole('button', { name: t('inv.addPrice'), exact: true })
        .first()
        .click();
      await page.locator('#price-amount').fill('777');
    },
    shown: (page) => page.getByTestId('price-form'),
  },
};

for (const [name, opener] of Object.entries(OPENERS)) {
  for (const move of MOVES) {
    test(`S34 ${name} opened on Bars does not survive a move to Coins (${move})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const hrefs = await twoHoldings(page);
      // History: Coins, then Bars, so Back from Bars shows Coins.
      await push(page, hrefs.Bars ?? '');
      await expect(h1(page, 'Bars')).toBeVisible();
      const before = await stored(page);
      await opener.open(page);
      await expect(opener.shown(page)).toBeVisible();
      await moveTo(page, move, hrefs.Coins ?? '', 'Coins');
      await expect(opener.shown(page)).toHaveCount(0);
      expect(await stored(page)).toEqual(before);
    });
  }
}

test('S34 a trade voided after Back voids Coins only, once', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await twoHoldings(page);
  await push(page, hrefs.Bars ?? '');
  await expect(h1(page, 'Bars')).toBeVisible();
  await moveTo(page, 'back', hrefs.Coins ?? '', 'Coins');
  await OPENERS['void trade']!.open(page);
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('inv.trade.void') })
    .dblclick();
  await expect(page.getByTestId('trades-voided')).toBeVisible();
  const after = await stored(page);
  expect(after.trades.filter((s) => s.includes('void'))).toHaveLength(1);
  expect(after.trades.find((s) => s.startsWith('Coins'))).toContain('void');
  expect(after.trades.find((s) => s.startsWith('Bars'))).not.toContain('void');
});
