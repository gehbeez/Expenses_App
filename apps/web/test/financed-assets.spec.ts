import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { translate, type Language } from '@expense-planner/ui';
import { expect, goOffline, onboard, paramOf, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-117 (ADR-054), with S27 (EP-044) and S24 (EP-060): an asset bought in installments. Only the
// down payment leaves the wallet; the asset's cost is the full price; the charge is an expense;
// S15 and S33 link each other; a price correction changes what is owed and the cost, never a
// wallet; S27 counts the asset and its debt once each. Offline, both languages. The correction
// is bound to its asset (ADR-047): a move to another asset leaves nothing written.

type Key = Parameters<typeof translate>[1];

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

function nextMonth(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10);
}

/** A car for 1,200: 200 down, 1,000 over 4 months to Tabby, a 60 charge added to what is owed. */
async function buyAsset(page: Page, language: Language, name = 'Car') {
  const t = (key: Key) => translate(language, key);
  await more(page, 'debts');
  await page.getByRole('link', { name: t('inst.buy') }).click();
  await expect(page.getByRole('heading', { name: t('inst.title') })).toBeVisible();
  await page.getByLabel(t('inst.asAsset')).check();
  await expect(page.getByLabel(t('inst.category'))).toHaveCount(0);
  await page.getByLabel(t('inst.assetName')).fill(name);
  await page.getByLabel(t('asset.kind')).selectOption('vehicle');
  await page.getByLabel(t('asset.ownership.yours')).fill('100');
  await page.getByLabel(t('inst.price')).fill('1200');
  await page.locator('#inst-provider').fill('Tabby');
  await page.getByLabel(t('inst.downPayment')).fill('200');
  await page.getByRole('button', { name: t('inst.addCharge') }).click();
  await page.getByLabel(t('inst.chargeAmount')).fill('60');
  await page.getByLabel(t('inst.count')).fill('4');
  await page.getByLabel(t('inst.firstDue')).fill(nextMonth());
  await expect(page.getByTestId('inst-obligation')).toContainText('1,060.00');
  await page.getByRole('button', { name: t('inst.save') }).click();
  await expect(page.getByTestId('financing-owed')).toContainText('1,060.00');
}

for (const language of ['en', 'ar'] as const) {
  const t = (key: Key, params: Record<string, string> = {}) => translate(language, key, params);

  test(`an asset bought in installments (${language}): cost, debt, correction and net worth`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await onboard(page, { language, opening: '5000' });
    await goOffline(page);
    await buyAsset(page, language);
    await axe(page);
    // S15 names the asset, and shows what is financed, not a price of its own.
    await expect(page.getByTestId('debt-source-asset')).toHaveText('Car');
    await page.getByTestId('debt-source-asset').click();

    // S33: the full price is the cost; only the down payment left the wallet.
    await expect(page.getByRole('heading', { level: 1, name: 'Car' })).toBeVisible();
    await expect(page.getByTestId('asset-financed-price')).toContainText('1,200.00');
    await expect(page.getByTestId('asset-financed-down')).toContainText('200.00');
    await expect(page.getByTestId('asset-financed-principal')).toContainText('1,000.00');
    await expect(page.getByTestId('asset-financed-owed')).toContainText('1,060.00');
    await expect(page.getByTestId('asset-cost')).toContainText('1,200.00');
    await axe(page);

    // A correction to 1,100 lowers what is owed and the cost; no wallet moves.
    await page.getByRole('button', { name: t('asset.financed.correct') }).click();
    await page.getByLabel(t('asset.financed.newPrice')).fill('1100');
    await page.getByRole('button', { name: t('asset.financed.save') }).click();
    await expect(page.getByTestId('asset-financed-form')).toHaveCount(0);
    await expect(page.getByTestId('asset-financed-owed')).toContainText('960.00');
    await expect(page.getByTestId('asset-financed-principal')).toContainText('900.00');
    await expect(page.getByTestId('asset-cost')).toContainText('1,100.00');

    // S27: the wallet after the down payment, the asset at its value, the debt once.
    await more(page, 'net-worth');
    await expect(page.locator('[data-screen-id="S27"]')).toBeVisible();
    await expect(page.getByTestId('nw-wallets')).toContainText('4,800.00');
    await expect(page.getByTestId('nw-assets')).toContainText('1,200.00');
    await expect(page.getByTestId('nw-payables')).toContainText('960.00');
    await expect(page.getByTestId('nw-net-worth')).toContainText('5,040.00');
    await expect(page.getByTestId('nw-trend-row')).not.toHaveCount(0);
    await axe(page);

    // S24 with no investments says so and leads to S34.
    await more(page, 'investment-overview');
    await expect(page.getByTestId('inv-dash-empty')).toBeVisible();
    await axe(page);
  });
}

// ---------------------------------------------------------------------------------------------
// ADR-047: the price correction is bound to its asset
// ---------------------------------------------------------------------------------------------

const en = (key: Key) => translate('en', key);

/** The financed assets and their debts as stored, versions included, and the ledger's size. */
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
    const result = {
      assets: (await all('assets'))
        .map((a) => `${String(a.name)} v${String(a.version)} ${JSON.stringify(a.financing)}`)
        .sort(),
      debts: (await all('debts'))
        .map((d) => `${String(d.principalMinor)} v${String(d.version)}`)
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

for (const move of MOVES) {
  test(`S33 a price correction typed for Car is not saved on Bike (${move})`, async ({ page }) => {
    test.setTimeout(120_000);
    await onboard(page, { opening: '5000' });
    const hrefs: Record<string, string> = {};
    for (const name of ['Car', 'Bike']) {
      await buyAsset(page, 'en', name);
      await page.getByTestId('debt-source-asset').click();
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      const url = new URL(page.url());
      hrefs[name] = `${url.pathname}${url.hash}`;
    }
    const shown = async (href: string) => {
      const name = Object.entries(hrefs).find(
        ([, h]) => paramOf(h, 'id') === paramOf(href, 'id'),
      )?.[0];
      await expect(page.getByRole('heading', { level: 1, name: name ?? '?' })).toBeVisible();
    };
    // Car then Bike in history, Car shown.
    await push(page, hrefs.Car ?? '');
    await shown(hrefs.Car ?? '');
    const before = await stored(page);
    await page.getByRole('button', { name: en('asset.financed.correct') }).click();
    await page.getByLabel(en('asset.financed.newPrice')).fill('1100');
    const to = hrefs.Bike ?? '';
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
    await expect(page.getByTestId('asset-financed-form')).toHaveCount(0);
    expect(await stored(page)).toEqual(before);
  });
}
