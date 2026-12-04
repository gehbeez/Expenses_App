import type { Page } from '@playwright/test';
import {
  expect,
  goOffline,
  onboard,
  paramOf,
  pickCategory,
  pickWallet,
  tab,
  test,
} from './fixtures.ts';

// EP-107 remediation (record identity): when a screen moves to another record of the same kind,
// nothing opened for the first record may act on the second, and nothing may act on the first
// while the second is shown. Before the fix, a Delete, Adjust, Change opening or Edit panel
// opened on one wallet stayed open on the next, with its typed values and its target
// (docs/ep-107/record-identity.md). Every case checks the stored data, not only the screen.

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** The records and ledger as stored, read from IndexedDB with wallet names for ids. */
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
    const wallets = await all('wallets');
    const names = Object.fromEntries(wallets.map((w) => [String(w.id), String(w.name)]));
    const result = {
      wallets: wallets
        .map((w) => `${String(w.name)}${w.deletedAt == null ? '' : ' (deleted)'}`)
        .sort(),
      entries: (await all('ledgerEntries'))
        .map(
          (e) =>
            `${names[String(e.walletId)] ?? '?'} ${String(e.entryType)} ${String(e.deltaMinor)}`,
        )
        .sort(),
      transactions: (await all('transactions'))
        .map((r) => `${String(r.amountMinor)} ${String(r.status)}`)
        .sort(),
      refunds: (await all('refunds'))
        .map((r) => `${String(r.amountMinor)} ${String(r.status)}`)
        .sort(),
    };
    db.close();
    return result;
  });
}

/** A move made by the app's router, as a link does. */
const push = (page: Page, href: string) =>
  page.evaluate((to) => {
    (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push(to);
  }, href);

async function addWallet(page: Page, name: string) {
  await tab(page, 'wallets');
  await page.getByRole('link', { name: 'Add wallet' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Opening balance').fill('0');
  await page.getByRole('button', { name: 'Create wallet' }).click();
  await expect(h1(page, name)).toBeVisible();
}

async function hrefOf(page: Page, name: string): Promise<string> {
  await tab(page, 'wallets');
  const href = await page
    .locator(`.wallet-row[data-wallet="${name}"]`)
    .getByRole('link')
    .getAttribute('href');
  expect(href).toMatch(/#id=/);
  return href ?? '';
}

async function wallets(page: Page, names: string[]): Promise<Record<string, string>> {
  await onboard(page, { opening: '100' });
  for (const name of names.slice(1)) await addWallet(page, name);
  const hrefs: Record<string, string> = {};
  for (const name of names) hrefs[name] = await hrefOf(page, name);
  return hrefs;
}

/**
 * Whichever move landed last, the screen shows the wallet its address names (a move that
 * another move overtook before it finished leaves no history entry, which is Next.js's
 * behaviour). Returns that wallet's name.
 */
async function shownMatchesAddress(page: Page, hrefs: Record<string, string>): Promise<string> {
  let shown = '';
  await expect
    .poll(async () => {
      const id = paramOf(page.url(), 'id');
      const name = Object.keys(hrefs).find((n) => paramOf(hrefs[n] ?? '', 'id') === id);
      if (name === undefined) return `address names no wallet: ${page.url()}`;
      shown = name;
      return (await h1(page, name).count()) === 1 ? 'matches' : `address ${name}, screen differs`;
    })
    .toBe('matches');
  return shown;
}

type Move = 'link' | 'back' | 'address' | 'legacy';
const MOVES: Move[] = ['link', 'back', 'address', 'legacy'];

/**
 * Shows `from`, then moves to `to` on the same screen by `move`. For `back`, `to` is shown
 * first, so Back returns to it.
 */
async function arrive(
  page: Page,
  move: Move,
  from: string,
  to: string,
  hrefs: Record<string, string>,
) {
  if (move === 'back') {
    await push(page, hrefs[to] ?? '');
    await expect(h1(page, to)).toBeVisible();
  }
  await push(page, hrefs[from] ?? '');
  await expect(h1(page, from)).toBeVisible();
}

async function leave(page: Page, move: Move, to: string, hrefs: Record<string, string>) {
  const href = hrefs[to] ?? '';
  if (move === 'link') await push(page, href);
  if (move === 'back') await page.goBack();
  if (move === 'address') {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, new URL(href, 'http://localhost').hash);
  }
  // An older address reaching the screen within the app (a bookmark list, an old tab's link).
  if (move === 'legacy') await push(page, `/wallets/detail/?id=${paramOf(href, 'id') ?? ''}`);
  await expect(h1(page, to)).toBeVisible();
}

const WALLET_ACTIONS = {
  delete: {
    open: (page: Page) => page.getByRole('button', { name: 'Delete wallet' }).click(),
    shown: (page: Page) => page.getByRole('alertdialog'),
  },
  adjust: {
    open: async (page: Page) => {
      await page.getByRole('button', { name: 'Adjust balance' }).click();
      await page.locator('#wallet-amount').fill('55');
    },
    shown: (page: Page) => page.locator('#wallet-amount'),
  },
  opening: {
    open: async (page: Page) => {
      await page.getByRole('button', { name: 'Change opening balance' }).click();
      await page.locator('#wallet-amount').fill('77');
    },
    shown: (page: Page) => page.locator('#wallet-amount'),
  },
  edit: {
    open: async (page: Page) => {
      await page.getByRole('button', { name: 'Edit details' }).click();
      await page.getByLabel('Name').fill('Renamed');
    },
    shown: (page: Page) => page.getByLabel('Name'),
  },
} as const;

for (const move of MOVES) {
  for (const [action, { open, shown }] of Object.entries(WALLET_ACTIONS)) {
    test(`wallet ${action} opened on Cash does not survive a move to Bank (${move})`, async ({
      page,
    }) => {
      const hrefs = await wallets(page, ['Cash', 'Bank']);
      await arrive(page, move, 'Cash', 'Bank', hrefs);
      const before = await stored(page);
      await open(page);
      await expect(shown(page)).toBeVisible();
      await leave(page, move, 'Bank', hrefs);
      await expect(shown(page)).toHaveCount(0);
      // The screen started again: no leftover message from Cash's action either.
      await expect(page.getByText('This action was cancelled')).toHaveCount(0);
      expect(await stored(page)).toEqual(before);
    });
  }
}

test('a delete started again on the new wallet names it and deletes only it', async ({ page }) => {
  const hrefs = await wallets(page, ['Cash', 'Bank']);
  await arrive(page, 'link', 'Cash', 'Bank', hrefs);
  await page.getByRole('button', { name: 'Delete wallet' }).click();
  await leave(page, 'link', 'Bank', hrefs);
  await page.getByRole('button', { name: 'Delete wallet' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Delete Bank?');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete wallet' }).click();
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  expect((await stored(page)).wallets).toEqual(['Bank (deleted)', 'Cash']);
});

test('an adjustment confirmed on Cash stays on Cash when the screen moves on at once', async ({
  page,
}) => {
  const hrefs = await wallets(page, ['Cash', 'Bank']);
  await arrive(page, 'link', 'Cash', 'Bank', hrefs);
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await page.locator('#wallet-amount').fill('130');
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await push(page, hrefs.Bank ?? '');
  await expect(h1(page, 'Bank')).toBeVisible();
  await expect
    .poll(async () => (await stored(page)).entries)
    .toEqual(['Bank OPENING 0', 'Cash ADJUSTMENT 3000', 'Cash OPENING 10000']);
  await expect(page.locator('#wallet-amount')).toHaveCount(0);
  await expect(page.getByTestId('balance')).toContainText('0.00');
});

test('a delete confirmed on Cash deletes only Cash, and never leaves its screen on another wallet', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const hrefs = await wallets(page, ['Cash', 'Bank']);
  await arrive(page, 'link', 'Cash', 'Bank', hrefs);
  await page.getByRole('button', { name: 'Delete wallet' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete wallet' }).click();
  await push(page, hrefs.Bank ?? '');
  await expect.poll(async () => (await stored(page)).wallets).toEqual(['Bank', 'Cash (deleted)']);
  // Two moves race here, both the user's: the delete's own move to Wallets (when the delete ends
  // while Cash is still shown) and the move to Bank. Either may land last; Cash's screen, or a
  // panel of it, must not remain.
  await page.waitForTimeout(1000);
  await expect(h1(page, 'Cash')).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  const onList = await page.locator('[data-screen-id="S06"]').count();
  if (onList === 0) await expect(h1(page, 'Bank')).toBeVisible();
});

test('a double click on Confirm adjusts once', async ({ page }) => {
  await wallets(page, ['Cash']);
  await page.locator('.wallet-row[data-wallet="Cash"]').getByRole('link').click();
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await page.locator('#wallet-amount').fill('150');
  await page.getByRole('button', { name: 'Confirm', exact: true }).dblclick();
  await expect(page.getByTestId('balance')).toContainText('150.00');
  expect((await stored(page)).entries).toEqual(['Cash ADJUSTMENT 5000', 'Cash OPENING 10000']);
});

test('rapid moves between three wallets: the screen matches the address and nothing changes', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const hrefs = await wallets(page, ['Cash', 'Bank', 'Card']);
  const before = await stored(page);
  const names = ['Cash', 'Bank', 'Card'];
  for (let i = 0; i < 12; i++) {
    const name = names[i % 3] ?? 'Cash';
    await push(page, hrefs[name] ?? '');
    if (i % 2 === 0) {
      await expect(h1(page, name)).toBeVisible();
      await page.getByRole('button', { name: 'Delete wallet' }).click();
    }
  }
  // Moves without waiting, the last one by the address.
  await push(page, hrefs.Card ?? '');
  await push(page, hrefs.Cash ?? '');
  await page.evaluate(
    (hash) => {
      window.location.hash = hash;
    },
    new URL(hrefs.Bank ?? '', 'http://localhost').hash,
  );
  await shownMatchesAddress(page, hrefs);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('a move while the next wallets are still loading shows only the wallet addressed, offline', async ({
  page,
  browserName,
}) => {
  // A reload empties the app's cache, so Bank and Card load when first opened. Playwright's
  // WebKit drops storage on a full load (EP-010).
  test.skip(browserName === 'webkit', 'WebKit drops storage on a full load');
  test.setTimeout(120_000);
  const hrefs = await wallets(page, ['Cash', 'Bank', 'Card']);
  await page.reload();
  await expect(page.locator('[data-screen-id="S06"]')).toBeVisible();
  await goOffline(page);
  await push(page, hrefs.Cash ?? '');
  await expect(h1(page, 'Cash')).toBeVisible();
  const before = await stored(page);
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await page.locator('#wallet-amount').fill('9');
  await push(page, hrefs.Bank ?? '');
  await push(page, hrefs.Card ?? '');
  await shownMatchesAddress(page, hrefs);
  await expect(page.locator('#wallet-amount')).toHaveCount(0);
  await page.goBack();
  await shownMatchesAddress(page, hrefs);
  await expect(page.locator('#wallet-amount')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('a move while the next wallet is still loading shows only that wallet, offline', async ({
  page,
}) => {
  const hrefs = await wallets(page, ['Cash', 'Bank', 'Card']);
  await goOffline(page);
  await push(page, hrefs.Cash ?? '');
  await expect(h1(page, 'Cash')).toBeVisible();
  const before = await stored(page);
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await page.locator('#wallet-amount').fill('9');
  // Bank was never opened, so its detail loads; Card replaces it before or after it does.
  await push(page, hrefs.Bank ?? '');
  await push(page, hrefs.Card ?? '');
  await expect(h1(page, 'Card')).toBeVisible();
  await expect(page.locator('#wallet-amount')).toHaveCount(0);
  await page.goBack();
  await expect(h1(page, 'Bank')).toBeVisible();
  await expect(page.locator('#wallet-amount')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('offline: a Delete opened on one wallet does not follow Back to another', async ({ page }) => {
  const hrefs = await wallets(page, ['Cash', 'Bank']);
  await goOffline(page);
  await arrive(page, 'back', 'Cash', 'Bank', hrefs);
  const before = await stored(page);
  await page.getByRole('button', { name: 'Delete wallet' }).click();
  await leave(page, 'back', 'Bank', hrefs);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

async function addExpense(page: Page, amount: string): Promise<string> {
  await tab(page, 'add');
  await page.getByLabel('Amount').fill(amount);
  await pickCategory(page, 'Groceries');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  return new URL(page.url()).pathname + new URL(page.url()).hash;
}

test('S05: a Delete opened on one expense does not survive a move to another', async ({ page }) => {
  await onboard(page, { opening: '100' });
  const first = await addExpense(page, '11');
  const second = await addExpense(page, '22');
  await push(page, first);
  await expect(page.getByTestId('detail-amount')).toContainText('11.00');
  const before = await stored(page);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await push(page, second);
  await expect(page.getByTestId('detail-amount')).toContainText('22.00');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
  // Started again, it deletes only the expense shown.
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('.badge-voided')).toBeVisible();
  expect((await stored(page)).transactions).toEqual(['1100 posted', '2200 void']);
});

test('S05: a Delete opened on a transfer does not follow Back to its fee', async ({ page }) => {
  await wallets(page, ['Cash', 'Bank']);
  await page.locator('.wallet-row[data-wallet="Cash"]').getByRole('link').click();
  await page.getByRole('link', { name: 'Transfer' }).click();
  await page.getByLabel('Amount').fill('30');
  await pickWallet(page, 'Bank (SAR)', 'tx-destination');
  await page.getByLabel('Fee (optional)').fill('2');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-screen-id="S05"]')).toBeVisible();
  await tab(page, 'transactions');
  await page
    .getByTestId('history-row')
    .filter({ hasText: 'Transfer fee' })
    .getByRole('link')
    .click();
  const feeNote = page.getByText('This is the fee of a transfer.');
  await expect(feeNote).toBeVisible();
  // A fee is deleted with its transfer, so its own screen offers no Delete.
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  const before = await stored(page);
  await feeNote.getByRole('link').click();
  await expect(feeNote).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.goBack();
  await expect(feeNote).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('refund detail: a Delete opened on one refund does not survive a move to another', async ({
  page,
}) => {
  await onboard(page, { opening: '500' });
  const refundOf = async (amount: string) => {
    await addExpense(page, '100');
    await page.getByRole('link', { name: 'Refund', exact: true }).click();
    await page.getByLabel('Amount returned to the wallet').fill(amount);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByTestId('detail-amount')).toContainText(`${amount}.00`);
    return new URL(page.url()).pathname + new URL(page.url()).hash;
  };
  const first = await refundOf('10');
  const second = await refundOf('20');
  await push(page, first);
  await expect(page.getByTestId('detail-amount')).toContainText('10.00');
  const before = await stored(page);
  await page.getByRole('button', { name: 'Delete refund' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await push(page, second);
  await expect(page.getByTestId('detail-amount')).toContainText('20.00');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});
