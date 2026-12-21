import type { Locator, Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, goOffline, onboard, paramOf, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-042 (ADR-047): S33 asset detail. When the screen moves to another asset, nothing opened or
// typed for the first may act on the second, and nothing may act on the first while the second
// is shown. Every case checks what is stored, versions included, so any write shows.

type Key = Parameters<typeof translate>[1];
const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** Assets, their valuations and ownership changes, as stored, and the ledger's size. */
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
    const assets = await all('assets');
    const name = Object.fromEntries(assets.map((a) => [String(a.id), String(a.name)]));
    const state = (r: Record<string, unknown>) =>
      [`v${String(r.version)}`, r.deletedAt ? 'deleted' : '', r.disposal ? 'disposed' : '']
        .filter((s) => s !== '')
        .join(' ');
    const result = {
      assets: assets.map((a) => `${String(a.name)} ${state(a)}`).sort(),
      valuations: (await all('asset_valuations'))
        .map((v) => `${name[String(v.assetId)] ?? '?'} ${String(v.valueMinor)} ${state(v)}`)
        .sort(),
      ownership: (await all('asset_ownership'))
        .map((o) => `${name[String(o.assetId)] ?? '?'} ${String(o.basisPoints)} ${state(o)}`)
        .sort(),
      damage: (await all('asset_events'))
        .map((e) => `${name[String(e.assetId)] ?? '?'} ${String(e.description)} ${state(e)}`)
        .sort(),
      partSales: assets
        .flatMap((a) =>
          ((a.partSales ?? []) as Record<string, unknown>[]).map(
            (p) => `${String(a.name)} ${String(p.basisPointsSold)} ${p.undoneAt ? 'undone' : ''}`,
          ),
        )
        .sort(),
      entries: (await all('ledgerEntries')).length,
    };
    db.close();
    return result;
  });
}

const push = (page: Page, href: string) =>
  page.evaluate((to) => {
    (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push(to);
  }, href);

type Move = 'link' | 'back' | 'address' | 'legacy';
const MOVES: Move[] = ['link', 'back', 'address', 'legacy'];
type Shown = (href: string) => Promise<void>;

async function arrive(page: Page, from: string, to: string, shown: Shown) {
  await push(page, to);
  await shown(to);
  await push(page, from);
  await shown(from);
}

async function leave(page: Page, move: Move, to: string, shown: Shown) {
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
  await shown(to);
}

/**
 * Two assets already owned (no cash, so each can be deleted), each with one valuation and one
 * damage record; with `partSale`, each also sold 10% of itself for 100 (EP-042 part 2).
 */
async function assets(page: Page, { partSale = false } = {}): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  const hrefs: Record<string, string> = {};
  for (const name of ['Car', 'House']) {
    await more(page, 'assets');
    await expect(page.locator('[data-screen-id="S33"]')).toBeVisible();
    await page.locator('main a[href="/asset/edit/"]').first().click();
    await page.getByLabel(t('asset.name')).fill(name);
    await page.getByLabel(t('asset.value')).fill('1000');
    await page.getByRole('radio', { name: t('asset.acquisition.owned') }).click();
    await page.getByRole('button', { name: t('common.save'), exact: true }).click();
    await expect(h1(page, name)).toBeVisible();
    await page.getByLabel(t('asset.valuation.value')).fill('900');
    await page.getByRole('button', { name: t('asset.valuation.add') }).click();
    await expect(page.getByTestId('asset-valuation')).toHaveCount(1);
    await page.getByTestId('asset-damage-add').click();
    await page.getByLabel(t('asset.damage.description')).fill('Dent');
    await page.getByRole('button', { name: t('asset.damage.save') }).click();
    await expect(page.getByTestId('asset-damage-row')).toHaveCount(1);
    if (partSale) {
      await page.getByTestId('asset-sell').click();
      await page.getByRole('radio', { name: t('asset.sell.part') }).click();
      await page.getByLabel(t('asset.sell.percent')).fill('10');
      await page.getByLabel(t('asset.sell.wallet')).selectOption({ index: 1 });
      await page.getByLabel(t('asset.sell.gross')).fill('100');
      await page.getByRole('button', { name: t('asset.sell.confirmPart') }).click();
      await expect(page.getByTestId('asset-part-sale')).toHaveCount(1);
    }
    const url = new URL(page.url());
    hrefs[name] = `${url.pathname}${url.hash}`;
  }
  return hrefs;
}

const shownOf =
  (page: Page, hrefs: Record<string, string>): Shown =>
  async (href) => {
    const name = Object.entries(hrefs).find(
      ([, h]) => paramOf(h, 'id') === paramOf(href, 'id'),
    )?.[0];
    await expect(h1(page, name ?? '?')).toBeVisible();
  };

const DIALOGS: Record<
  string,
  { open: (page: Page) => Promise<void>; shown: (page: Page) => Locator }
> = {
  'delete asset': {
    open: (page) => page.getByTestId('asset-delete').click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  'delete valuation': {
    open: (page) =>
      page
        .getByTestId('asset-valuation')
        .first()
        .getByRole('button', { name: t('asset.row.delete') })
        .click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  'delete damage': {
    open: (page) =>
      page
        .getByTestId('asset-damage-row')
        .getByRole('button', { name: t('asset.damage.delete') })
        .click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  'sell or close': {
    open: async (page) => {
      await page.getByTestId('asset-sell').click();
      await page.getByRole('radio', { name: t('asset.sell.closed') }).click();
    },
    shown: (page) => page.getByTestId('asset-sell-form'),
  },
};

for (const [name, dialog] of Object.entries(DIALOGS)) {
  for (const move of MOVES) {
    test(`S33 ${name} opened on Car does not survive a move to House (${move})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const hrefs = await assets(page);
      const shown = shownOf(page, hrefs);
      await arrive(page, hrefs.Car ?? '', hrefs.House ?? '', shown);
      const before = await stored(page);
      await dialog.open(page);
      await expect(dialog.shown(page)).toBeVisible();
      await leave(page, move, hrefs.House ?? '', shown);
      await expect(dialog.shown(page)).toHaveCount(0);
      expect(await stored(page)).toEqual(before);
    });
  }
}

for (const move of MOVES) {
  test(`S33 undo of a part sale opened on Car does not survive a move to House (${move})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const hrefs = await assets(page, { partSale: true });
    const shown = shownOf(page, hrefs);
    await arrive(page, hrefs.Car ?? '', hrefs.House ?? '', shown);
    const before = await stored(page);
    expect(before.partSales).toEqual(['Car 1000 ', 'House 1000 ']);
    await page.getByTestId('asset-part-sale-undo').click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await leave(page, move, hrefs.House ?? '', shown);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(await stored(page)).toEqual(before);
  });

  test(`S33 a damage record typed for Car is not saved on House (${move})`, async ({ page }) => {
    test.setTimeout(90_000);
    const hrefs = await assets(page);
    const shown = shownOf(page, hrefs);
    await arrive(page, hrefs.Car ?? '', hrefs.House ?? '', shown);
    const before = await stored(page);
    await page.getByTestId('asset-damage-add').click();
    await page.getByLabel(t('asset.damage.description')).fill('Scratch');
    await leave(page, move, hrefs.House ?? '', shown);
    await expect(page.getByTestId('asset-damage-form')).toHaveCount(0);
    expect(await stored(page)).toEqual(before);
  });
}

test('S33 undo confirmed after Back undoes House only, once', async ({ page }) => {
  test.setTimeout(120_000);
  const hrefs = await assets(page, { partSale: true });
  const shown = shownOf(page, hrefs);
  await arrive(page, hrefs.Car ?? '', hrefs.House ?? '', shown);
  await page.getByTestId('asset-part-sale-undo').click();
  await leave(page, 'back', hrefs.House ?? '', shown);
  await page.getByTestId('asset-part-sale-undo').click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: t('asset.partSale.undo') })
    .dblclick();
  await expect(page.getByTestId('asset-part-sale-undo')).toHaveCount(0);
  expect((await stored(page)).partSales).toEqual(['Car 1000 ', 'House 1000 undone']);
});

for (const move of MOVES) {
  test(`S33 a valuation typed for Car is not saved on House (${move})`, async ({ page }) => {
    test.setTimeout(90_000);
    const hrefs = await assets(page);
    const shown = shownOf(page, hrefs);
    await arrive(page, hrefs.Car ?? '', hrefs.House ?? '', shown);
    const before = await stored(page);
    await page.locator('#asset-valuation-amount').fill('777');
    await leave(page, move, hrefs.House ?? '', shown);
    await expect(page.locator('#asset-valuation-amount')).toHaveValue('');
    expect(await stored(page)).toEqual(before);
  });
}

test('S33 close confirmed after Back closes House only', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await assets(page);
  const shown = shownOf(page, hrefs);
  await arrive(page, hrefs.Car ?? '', hrefs.House ?? '', shown);
  await DIALOGS['sell or close']!.open(page);
  await leave(page, 'back', hrefs.House ?? '', shown);
  await DIALOGS['sell or close']!.open(page);
  await page.getByRole('button', { name: t('asset.sell.confirmClosed') }).click();
  await expect(page.getByTestId('asset-state')).toHaveText(t('asset.state.closed'));
  expect((await stored(page)).assets).toEqual(['Car v0', 'House v1 disposed']);
});

test('S33 offline: a delete opened on Car does not follow Back to House', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await assets(page);
  const shown = shownOf(page, hrefs);
  await goOffline(page);
  await arrive(page, hrefs.Car ?? '', hrefs.House ?? '', shown);
  const before = await stored(page);
  await page.getByTestId('asset-delete').click();
  await leave(page, 'back', hrefs.House ?? '', shown);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S33 a double tap on Add valuation adds one valuation', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await assets(page);
  await push(page, hrefs.Car ?? '');
  await expect(h1(page, 'Car')).toBeVisible();
  await page.locator('#asset-valuation-amount').fill('850');
  await page.getByRole('button', { name: t('asset.valuation.add') }).dblclick();
  await expect(page.getByTestId('asset-valuation')).toHaveCount(2);
  expect((await stored(page)).valuations).toEqual([
    'Car 85000 v0',
    'Car 90000 v0',
    'House 90000 v0',
  ]);
});
