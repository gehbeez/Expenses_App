import type { Locator, Page } from '@playwright/test';
import { translate } from '@expense-planner/ui';
import { expect, goOffline, onboard, paramOf, test } from './fixtures.ts';
import { more } from './routes.ts';

// EP-107 PR B1 (ADR-047): S15 debts and the EP-038 screens. When a debt screen moves to another
// debt, nothing opened for the first may act on the second, and nothing may act on the first
// while the second is shown. Every case checks what is stored: debts with their write-offs and
// charges, payments, transactions, schedules and ledger entries.

type Key = Parameters<typeof translate>[1];
const t = (key: Key, params: Record<string, string> = {}) => translate('en', key, params);
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** The debts and what hangs on them, as stored, with names for ids. */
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
    type Charge = { amountMinor: number; status: string; rebates: { amountMinor: number }[] };
    const debts = await all('debts');
    const name = Object.fromEntries(debts.map((d) => [String(d.id), String(d.counterpartyName)]));
    const wallets = await all('wallets');
    const wallet = Object.fromEntries(wallets.map((w) => [String(w.id), String(w.name)]));
    const result = {
      debts: debts
        .map((d) => {
          const charges = ((d.charges as Charge[] | undefined) ?? [])
            .map(
              (c) =>
                `${c.amountMinor}${c.status}r${c.rebates.reduce((s, r) => s + r.amountMinor, 0)}`,
            )
            .join(',');
          const writeOff = (d.writeOff as { amountMinor: number } | null)?.amountMinor ?? 0;
          // ADR-048: forgiveness, with cancelled ones marked.
          const forgiven = (
            (d.forgiveness as { amountMinor: number; cancelledAt: string | null }[] | undefined) ??
            []
          )
            .map((f) => `${f.amountMinor}${f.cancelledAt === null ? '' : 'x'}`)
            .join(',');
          return `${String(d.counterpartyName)} ${String(d.principalMinor)} ${String(d.status)} wo${writeOff} [${charges}] f[${forgiven}]`;
        })
        .sort(),
      payments: (await all('debt_settlements'))
        .map(
          (s) => `${name[String(s.debtId)] ?? '?'} ${String(s.principalMinor)} ${String(s.status)}`,
        )
        .sort(),
      schedules: (await all('debt_schedule_versions'))
        .map((v) => name[String(v.debtId)] ?? '?')
        .sort(),
      transactions: (await all('transactions'))
        .map((r) => {
          const charge = r.debtCharge as { debtId: string } | undefined;
          const debt =
            name[String((r.financedByDebtId as string | undefined) ?? charge?.debtId)] ?? '';
          return `${String(r.amountMinor)} ${String(r.status)} ${debt}`;
        })
        .sort(),
      entries: (await all('ledgerEntries'))
        .map(
          (e) =>
            `${wallet[String(e.walletId)] ?? '?'} ${String(e.entryType)} ${String(e.deltaMinor)}`,
        )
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

/** A debt I owe, made on the debt form, with no wallet movement. */
async function payable(page: Page, name: string, amount: string) {
  await more(page, 'debts');
  await page.getByRole('link', { name: t('debt.add') }).click();
  await page.getByRole('radio', { name: t('debt.direction.payable') }).check();
  await page.getByLabel(t('debt.counterpartyName')).fill(name);
  await page.getByLabel(t('debt.amount')).fill(amount);
  await page.getByRole('button', { name: t('debt.save') }).click();
  await expect(h1(page, name)).toBeVisible();
}

async function charge(page: Page, amount: string) {
  await page.getByRole('link', { name: t('charge.title') }).click();
  await page.getByLabel(t('inst.chargeAmount')).fill(amount);
  await page.getByRole('button', { name: t('charge.save') }).click();
  await expect(page.getByTestId('charge-row')).toHaveCount(1);
}

async function pay(page: Page, amount: string) {
  await page.getByRole('link', { name: t('debt.pay') }).click();
  await page.getByLabel(t('payment.wallet')).selectOption({ index: 1 });
  await page.getByLabel(t('payment.amount')).fill(amount);
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(page.getByTestId('payment-row')).toHaveCount(1);
}

type Extra = 'charge' | 'payment' | 'forgiveness';

/** ADR-048: forgives part of the debt shown. */
async function forgive(page: Page, amount: string) {
  await page.getByRole('button', { name: t('forgive.action') }).click();
  await page.getByLabel(t('forgive.amount')).fill(amount);
  await page.getByRole('button', { name: t('forgive.save'), exact: true }).click();
  await expect(page.getByTestId('forgiveness-row')).toHaveCount(1);
}

/** Two debts I owe, Ali (300) and Sara (500), each with a charge or a payment if asked. */
async function debts(page: Page, extra: Extra[] = []): Promise<Record<string, string>> {
  await onboard(page, { opening: '5000' });
  for (const [name, amount] of [
    ['Ali', '300'],
    ['Sara', '500'],
  ] as const) {
    await payable(page, name, amount);
    if (extra.includes('charge')) await charge(page, '25');
    if (extra.includes('payment')) await pay(page, '50');
    if (extra.includes('forgiveness')) await forgive(page, '40');
  }
  await more(page, 'debts');
  const hrefs: Record<string, string> = {};
  for (const name of ['Ali', 'Sara']) {
    const href = await page
      .locator(`[data-testid="debt-row"][data-counterparty="${name}"] a`)
      .getAttribute('href');
    hrefs[name] = href ?? '';
  }
  return hrefs;
}

/** The address of a debt's screen: its detail, or one of its forms (pay, settle, charge, schedule). */
function at(detail: string, form?: string): string {
  // Keeps the address form of the app's own links (`#id=` since EP-107, `?id=` before).
  return form === undefined ? detail : detail.replace(/^\/debt\//, `/debt/${form}/`);
}

type Move = 'link' | 'back' | 'address' | 'legacy';
const MOVES: Move[] = ['link', 'back', 'address', 'legacy'];

/** Waits until the screen shows the record `href` names. */
type Shown = (href: string) => Promise<void>;

/** Shows `to`'s screen and then `from`'s, so that both are loaded and Back returns to `to`. */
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
  // An older address reaching the screen within the app: an old reminder, a bookmark.
  if (move === 'legacy') {
    const { pathname, hash } = new URL(to, 'http://localhost');
    await push(page, `${pathname}?${hash.slice(1)}`);
  }
  await shown(to);
}

const NAMES = (hrefs: Record<string, string>) =>
  Object.fromEntries(Object.entries(hrefs).map(([n, h]) => [paramOf(h, 'id') ?? '', n]));

/** S15 detail: the debt whose detail is shown, by its heading. */
const detailOf =
  (hrefs: Record<string, string>) =>
  (page: Page): Shown =>
  async (href) => {
    await expect(h1(page, NAMES(hrefs)[paramOf(href, 'id') ?? ''] ?? '?')).toBeVisible();
  };

/** A debt form on the debt its address names, showing its field. */
const formOf =
  (form: string) =>
  (page: Page): Shown =>
  async (href) => {
    const id = paramOf(href, 'id');
    await expect.poll(() => paramOf(page.url(), 'id')).toBe(id);
    await expect(page.locator(FORMS[form]?.field ?? '')).toBeVisible();
  };

// ---------------------------------------------------------------------------------------------
// S15 detail: dialogs opened on Ali must not survive a move to Sara (ADR-047, points 1 and 2)
// ---------------------------------------------------------------------------------------------

const DIALOGS: Record<
  string,
  { extra: Extra[]; open: (page: Page) => Promise<void>; shown: (page: Page) => Locator }
> = {
  'write-off': {
    extra: [],
    open: async (page) => {
      await page.getByRole('button', { name: t('debt.writeOff') }).click();
      await page.getByLabel(t('inst.reason')).fill('Gone');
    },
    shown: (page) => page.getByTestId('write-off'),
  },
  delete: {
    extra: [],
    open: (page) => page.getByRole('button', { name: t('debt.void') }).click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  'cancel payment': {
    extra: ['payment'],
    open: (page) => page.getByRole('button', { name: t('debt.payment.void') }).click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  rebate: {
    extra: ['charge'],
    open: async (page) => {
      await page.getByRole('button', { name: t('inst.rebate') }).click();
      await page.locator('#inst-dialog-amount').fill('5');
    },
    shown: (page) => page.getByTestId('inst-dialog'),
  },
  'cancel charge': {
    extra: ['charge'],
    open: (page) => page.getByRole('button', { name: t('inst.voidCharge') }).click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
  // ADR-048 (Batch 10 PR B).
  forgive: {
    extra: [],
    open: async (page) => {
      await page.getByRole('button', { name: t('forgive.action') }).click();
      await page.getByLabel(t('forgive.amount')).fill('10');
    },
    shown: (page) => page.getByTestId('forgive-panel'),
  },
  'cancel forgiveness': {
    extra: ['forgiveness'],
    open: (page) => page.getByRole('button', { name: t('forgive.cancel') }).click(),
    shown: (page) => page.getByRole('alertdialog'),
  },
};

for (const [name, dialog] of Object.entries(DIALOGS)) {
  for (const move of MOVES) {
    test(`S15 ${name} opened on Ali does not survive a move to Sara (${move})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const hrefs = await debts(page, dialog.extra);
      const shown = detailOf(hrefs)(page);
      await arrive(page, hrefs.Ali ?? '', hrefs.Sara ?? '', shown);
      const before = await stored(page);
      await dialog.open(page);
      await expect(dialog.shown(page)).toBeVisible();
      await leave(page, move, hrefs.Sara ?? '', shown);
      await expect(dialog.shown(page)).toHaveCount(0);
      expect(await stored(page)).toEqual(before);
    });
  }
}

test('S15 write-off on Sara after the move writes off Sara only', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const shown = detailOf(hrefs)(page);
  await arrive(page, hrefs.Ali ?? '', hrefs.Sara ?? '', shown);
  await page.getByRole('button', { name: t('debt.writeOff') }).click();
  await leave(page, 'back', hrefs.Sara ?? '', shown);
  await page.getByRole('button', { name: t('debt.writeOff') }).click();
  await page
    .getByTestId('write-off')
    .getByRole('button', { name: t('debt.writeOff') })
    .click();
  await expect(page.getByTestId('debt-status')).toHaveAttribute('data-status', 'writtenOff');
  expect((await stored(page)).debts).toEqual([
    'Ali 30000 posted wo0 [] f[]',
    'Sara 50000 posted wo50000 [] f[]',
  ]);
});

test('S15 forgiveness on Sara after the move forgives Sara only (ADR-048)', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const shown = detailOf(hrefs)(page);
  await arrive(page, hrefs.Ali ?? '', hrefs.Sara ?? '', shown);
  await page.getByRole('button', { name: t('forgive.action') }).click();
  await page.getByLabel(t('forgive.amount')).fill('70');
  await leave(page, 'back', hrefs.Sara ?? '', shown);
  await page.getByRole('button', { name: t('forgive.action') }).click();
  await page.getByLabel(t('forgive.amount')).fill('60');
  await page.getByRole('button', { name: t('forgive.save'), exact: true }).click();
  await expect(page.getByTestId('forgiveness-row')).toHaveCount(1);
  expect((await stored(page)).debts).toEqual([
    'Ali 30000 posted wo0 [] f[]',
    'Sara 50000 posted wo0 [] f[6000]',
  ]);
});

test('S15 a debt reminder opened while another debt write-off is open (old reminder address)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const shown = detailOf(hrefs)(page);
  await push(page, hrefs.Ali ?? '');
  await shown(hrefs.Ali ?? '');
  const before = await stored(page);
  await DIALOGS['write-off']?.open(page);
  // A reminder shown before this update opens `/debt/?id=…` in the same tab.
  await push(page, `/debt/?id=${paramOf(hrefs.Sara ?? '', 'id') ?? ''}`);
  await shown(hrefs.Sara ?? '');
  await expect(page.getByTestId('write-off')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S15 offline: a write-off opened on Ali does not follow Back to Sara', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const shown = detailOf(hrefs)(page);
  await goOffline(page);
  await arrive(page, hrefs.Ali ?? '', hrefs.Sara ?? '', shown);
  const before = await stored(page);
  await DIALOGS['write-off']?.open(page);
  await leave(page, 'back', hrefs.Sara ?? '', shown);
  await expect(page.getByTestId('write-off')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

test('S15 rapid moves with dialogs opened on the way: screen matches address, nothing written', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const hrefs = await debts(page);
  const shown = detailOf(hrefs)(page);
  const before = await stored(page);
  for (let i = 0; i < 8; i++) {
    const name = i % 2 === 0 ? 'Ali' : 'Sara';
    await push(page, hrefs[name] ?? '');
    if (i % 2 === 0) {
      await shown(hrefs[name] ?? '');
      await page
        .getByRole('button', { name: t('debt.writeOff') })
        .first()
        .click();
    }
  }
  await push(page, hrefs.Ali ?? '');
  await push(page, hrefs.Sara ?? '');
  await expect
    .poll(async () => {
      const name = NAMES(hrefs)[paramOf(page.url(), 'id') ?? ''] ?? '?';
      return (await h1(page, name).count()) === 1 ? 'matches' : `address ${name}, screen differs`;
    })
    .toBe('matches');
  await expect(page.getByTestId('write-off')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
});

// ---------------------------------------------------------------------------------------------
// Debt forms: payment, early settlement, charge, schedule (rows 6 to 9)
// ---------------------------------------------------------------------------------------------

/** Each form's field that is typed in, and its value when the form opens. */
const FORMS: Record<string, { field: string; fresh: string; fill: (page: Page) => Promise<void> }> =
  {
    pay: {
      field: '#payment-amount',
      fresh: '',
      fill: async (page) => {
        await page.getByLabel(t('payment.wallet')).selectOption({ index: 1 });
        await page.locator('#payment-amount').fill('40');
      },
    },
    settle: {
      field: '#settle-discount',
      fresh: '',
      fill: (page) => page.locator('#settle-discount').fill('7'),
    },
    charge: {
      field: '#charge-amount',
      fresh: '',
      fill: (page) => page.locator('#charge-amount').fill('9'),
    },
    schedule: {
      field: '#schedule-count',
      fresh: '12',
      fill: (page) => page.locator('#schedule-count').fill('3'),
    },
  };

for (const [form, spec] of Object.entries(FORMS)) {
  for (const move of MOVES) {
    test(`debt ${form} form typed for Ali starts fresh for Sara, nothing written (${move})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const hrefs = await debts(page);
      const shown = formOf(form)(page);
      const ali = at(hrefs.Ali ?? '', form);
      const sara = at(hrefs.Sara ?? '', form);
      await arrive(page, ali, sara, shown);
      const before = await stored(page);
      await spec.fill(page);
      await leave(page, move, sara, shown);
      await expect(page.getByRole('alert').filter({ hasText: 'cancelled' })).toHaveCount(0);
      await expect(page.locator(spec.field)).toHaveValue(spec.fresh);
      expect(await stored(page)).toEqual(before);
    });
  }
}

test('a payment saved after a move is Sara’s, and Ali is unchanged', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const shown = formOf('pay')(page);
  await arrive(page, at(hrefs.Ali ?? '', 'pay'), at(hrefs.Sara ?? '', 'pay'), shown);
  await FORMS.pay?.fill(page);
  await leave(page, 'back', at(hrefs.Sara ?? '', 'pay'), shown);
  await FORMS.pay?.fill(page);
  await page.getByRole('button', { name: t('payment.save') }).click();
  await expect(h1(page, 'Sara')).toBeVisible();
  expect((await stored(page)).payments).toEqual(['Sara 4000 posted']);
});

test('a double click on Save payment records one payment', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  await push(page, at(hrefs.Ali ?? '', 'pay'));
  await FORMS.pay?.fill(page);
  await page.getByRole('button', { name: t('payment.save') }).dblclick();
  await expect(h1(page, 'Ali')).toBeVisible();
  expect((await stored(page)).payments).toEqual(['Ali 4000 posted']);
});

test('offline: a payment form typed for Ali does not follow Back to Sara', async ({ page }) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const shown = formOf('pay')(page);
  await goOffline(page);
  await arrive(page, at(hrefs.Ali ?? '', 'pay'), at(hrefs.Sara ?? '', 'pay'), shown);
  const before = await stored(page);
  await FORMS.pay?.fill(page);
  await leave(page, 'back', at(hrefs.Sara ?? '', 'pay'), shown);
  await expect(page.locator('#payment-amount')).toHaveValue('');
  expect(await stored(page)).toEqual(before);
});

// ---------------------------------------------------------------------------------------------
// Forms with one move each (B2): the debt form and Buy in installments (rows 5 and 10)
// ---------------------------------------------------------------------------------------------

test('the debt form editing Ali starts fresh when it moves to Sara, nothing written', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const edit = (name: string) => at(hrefs[name] ?? '', 'edit');
  const shown = () => page.locator('#debt-name');
  await push(page, edit('Sara'));
  await expect(shown()).toHaveValue('Sara');
  await push(page, edit('Ali'));
  await expect(shown()).toHaveValue('Ali');
  const before = await stored(page);
  await page.locator('#debt-amount').fill('999');
  await page.goBack();
  await expect(shown()).toHaveValue('Sara');
  await expect(page.locator('#debt-amount')).toHaveValue('500.00');
  expect(await stored(page)).toEqual(before);
});

test('Buy in installments handed over twice starts fresh with the second values', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const hrefs = await debts(page);
  const sep = (hrefs.Ali ?? '').includes('#') ? '#' : '?';
  const before = await stored(page);
  await push(page, `/debt/installments/${sep}amount=100&note=Phone`);
  await expect(page.locator('#inst-what')).toHaveValue('Phone');
  await page.locator('#inst-what').fill('Typed');
  await push(page, `/debt/installments/${sep}amount=200&note=Laptop`);
  await expect(page.locator('#inst-what')).toHaveValue('Laptop');
  expect(await stored(page)).toEqual(before);
});
