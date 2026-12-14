import {
  EMPTY_HISTORY_FILTER,
  HistoryFilterSchema,
  type HistoryFilter,
  type TransactionInput,
} from '@expense-planner/contracts';
import { historyDateOf, historyIdOf, type HistoryRecord } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import {
  createWallet,
  historyDays,
  historyFilterFromParams,
  historyFilterOptions,
  historyFilterToParams,
  openTransactionEditor,
  transactionHistory,
  utcBoundsOf,
  type HistoryPage,
  type OpenProfile,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x5000;
const next = () => uuid(n++);

/** Local date 2026-11-DD at HH:00 Riyadh (UTC+3). */
const when = (day: number, hour = 12) => {
  const dd = String(day).padStart(2, '0');
  const utcHour = String(hour - 3).padStart(2, '0');
  return {
    occurredAt: `2026-11-${dd}T${utcHour}:00:00.000Z`,
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: `2026-11-${dd}`,
  };
};

async function setup() {
  const ctx = await onboardedProfile();
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    next(),
  );
  const bank = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '0' },
    next(),
  );
  const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
  const salary = editor.categories.income.find((o) => o.category.seedKey === 'salary')!;
  const repo = ctx.active.session.transactions;
  const expense = (day: number, amountMinor: number, over: Partial<TransactionInput> = {}) =>
    repo.record(
      {
        transactionId: next(),
        kind: 'expense',
        walletId: cash.id,
        categoryId: groceries.category.id,
        amountMinor,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...when(day),
        ...over,
      },
      next(),
    );
  const transfer = (day: number, amountMinor: number) =>
    repo.recordTransfer(
      {
        transferId: next(),
        sourceWalletId: cash.id,
        destinationWalletId: bank.id,
        sourceAmountMinor: amountMinor,
        destinationAmountMinor: amountMinor,
        rate: null,
        note: 'To bank',
        fee: null,
        ...when(day, 15),
      },
      next(),
    );
  return { ...ctx, cash, bank, groceries, salary, repo, expense, transfer };
}

async function readAll(active: OpenProfile, filter: HistoryFilter, pageSize?: number) {
  const pages: HistoryPage[] = [];
  let after: string | null = null;
  do {
    const page = await transactionHistory(active, filter, after, pageSize);
    pages.push(page);
    after = page.next;
  } while (after !== null);
  return pages;
}

const ids = (items: readonly HistoryRecord[]) => items.map(historyIdOf);

describe('S03 transaction history (EP-011)', () => {
  it('merges transactions and transfers newest first and shows a new entry at once', async () => {
    const { active, expense, transfer } = await setup();
    const a = await expense(10, 1000);
    const t = await transfer(11, 5000);
    const b = await expense(12, 2000);
    const [page] = await readAll(active, EMPTY_HISTORY_FILTER);
    expect(ids(page!.items)).toEqual([b.id, t.transfer.id, a.id]);
    expect(page!.next).toBeNull();
    const c = await expense(13, 300);
    const [again] = await readAll(active, EMPTY_HISTORY_FILTER);
    expect(ids(again!.items)[0]).toBe(c.id);
  });

  it('pages without gaps or duplicates and ends every page with a whole day', async () => {
    const { active, expense } = await setup();
    const recorded: string[] = [];
    // 3 entries a day for 10 days, recorded out of order.
    for (const day of [14, 10, 12, 11, 13, 19, 15, 17, 16, 18]) {
      for (let i = 0; i < 3; i++) recorded.push((await expense(day, 100 + i)).id);
    }
    const pages = await readAll(active, EMPTY_HISTORY_FILTER, 7);
    const all = pages.flatMap((p) => ids(p.items));
    expect(all).toHaveLength(30);
    expect(new Set(all).size).toBe(30);
    expect(new Set(all)).toEqual(new Set(recorded));
    for (const page of pages) expect(page.items.length % 3).toBe(0); // 7 rounded up to 9
    const dates = pages.map((p) => [...new Set(p.items.map(historyDateOf))]);
    const flat = dates.flat();
    expect(new Set(flat).size).toBe(flat.length); // no day split across pages
  });

  it('shows voided entries and leaves them out of day totals', async () => {
    const { active, expense, repo, transfer } = await setup();
    const kept = await expense(10, 1500);
    const gone = await expense(10, 999);
    await repo.void(gone.id, gone.version, next());
    await transfer(10, 4000);
    const pages = await readAll(active, EMPTY_HISTORY_FILTER);
    expect(ids(pages[0]!.items)).toContain(gone.id);
    const [day] = historyDays(pages);
    expect(day!.rows).toHaveLength(3);
    expect(day!.rows.map((r) => [r.walletName, r.destinationName, r.categoryName])).toEqual([
      ['Cash', 'Bank', null],
      ['Cash', null, 'Groceries'],
      ['Cash', null, 'Groceries'],
    ]);
    expect(day!.totals).toEqual([
      {
        currency: 'SAR',
        incomeMinor: 0,
        expenseMinor: kept.amountMinor,
        refundsMinor: 0,
        incomeReturnsMinor: 0,
      },
    ]);
  });

  it('filters by inclusive local dates, including entries near midnight', async () => {
    const { active, expense } = await setup();
    await expense(10, 100);
    // 00:30 Riyadh on 11 Nov is 21:30 UTC on 10 Nov.
    const early = await expense(11, 200, {
      occurredAt: '2026-11-10T21:30:00.000Z',
      occurredLocalDate: '2026-11-11',
    });
    const late = await expense(12, 300, {
      occurredAt: '2026-11-12T20:59:00.000Z',
      occurredLocalDate: '2026-11-12',
    });
    await expense(13, 400);
    const filter = HistoryFilterSchema.parse({ from: '2026-11-11', to: '2026-11-12' });
    const pages = await readAll(active, filter);
    expect(ids(pages.flatMap((p) => p.items))).toEqual([late.id, early.id]);
  });

  it('combines facets with AND and choices with OR, and clearing restores everything', async () => {
    const { active, expense, transfer, salary, bank } = await setup();
    const food = await expense(10, 1000, { note: 'Weekly shop', priority: 'essential' });
    const pay = await expense(11, 900000, {
      kind: 'income',
      categoryId: salary.category.id,
      walletId: bank.id,
    });
    const move = await transfer(12, 5000);
    const items = async (f: Partial<HistoryFilter>) =>
      ids((await readAll(active, HistoryFilterSchema.parse(f))).flatMap((p) => p.items));
    expect(await items({ types: ['income', 'transfer'] })).toEqual([move.transfer.id, pay.id]);
    expect(await items({ walletIds: [bank.id] })).toEqual([move.transfer.id, pay.id]);
    expect(await items({ walletIds: [bank.id], types: ['income'] })).toEqual([pay.id]);
    expect(await items({ text: 'grocer' })).toEqual([food.id]);
    expect(await items({ text: 'SHOP' })).toEqual([food.id]);
    expect(await items({ priorities: ['essential'] })).toEqual([food.id]);
    expect(await items({ minAmount: '50', maxAmount: '8999.99' })).toEqual([move.transfer.id]);
    expect(await items({ minAmount: '9000', maxAmount: '9000' })).toEqual([pay.id]);
    expect(await items({ text: 'nothing like this' })).toEqual([]);
    expect(await items({})).toEqual([move.transfer.id, pay.id, food.id]);
  });

  it('never writes while reading or filtering', async () => {
    const { active, expense, store } = await setup();
    await expense(10, 100);
    const snapshot = () =>
      store.transaction(async (tx) => ({
        tx: await tx.listByOccurred('transactions', { ownerId: active.profile.id }),
        entries: await tx.listEntries({ ownerId: active.profile.id, limit: 1000 }),
      }));
    const before = JSON.stringify(await snapshot());
    await readAll(active, HistoryFilterSchema.parse({ text: 'x', types: ['expense'] }));
    await readAll(active, EMPTY_HISTORY_FILTER);
    expect(JSON.stringify(await snapshot())).toBe(before);
  });

  it('pages through 5,000 entries quickly with a filter that matches few', async () => {
    const { active, expense, repo, store } = await setup();
    // Seeded straight into the store: the speed of reading is measured, not of posting.
    const template = await expense(10, 100);
    await store.transaction(async (tx) => {
      for (let i = 1; i < 5000; i++) {
        await tx.put(
          'transactions',
          {
            ...template,
            id: uuid(0x100000 + i),
            amountMinor: 100 + i,
            note: i % 500 === 0 ? 'rare' : null,
            ...when(10 + (i % 20)),
          },
          null,
        );
      }
    });
    const started = Date.now();
    const filtered = await readAll(active, HistoryFilterSchema.parse({ text: 'rare' }));
    const first = await transactionHistory(active, EMPTY_HISTORY_FILTER);
    const elapsed = Date.now() - started;
    expect(filtered.flatMap((p) => p.items)).toHaveLength(9);
    expect(first.items.length).toBeGreaterThanOrEqual(50);
    expect(elapsed).toBeLessThan(5000);
    expect((await repo.listByOccurred({ limit: 1 })).items).toHaveLength(1);
  }, 60_000);
});

describe('S19 filter options', () => {
  it('lists wallets and categories by kind with their shown names', async () => {
    const { active } = await setup();
    const options = await historyFilterOptions(active);
    expect(options.wallets.map((w) => w.name)).toEqual(['Cash', 'Bank']);
    expect(options.categories.expense.map((c) => c.name)).toContain('Groceries');
    expect(options.categories.income.map((c) => c.name)).toContain('Salary');
    expect(options.categories.expense).toHaveLength(24); // 16 main + 8 starter (ADR-036)
    expect(options.categories.expense.map((c) => c.name)).toContain('Transport › Parking');
    expect(options.categories.income).toHaveLength(5);
  });
});

describe('history filters in links', () => {
  it('round-trips a filter through link parameters', () => {
    const filter = HistoryFilterSchema.parse({
      text: 'shop',
      from: '2026-11-01',
      to: '2026-11-30',
      minAmount: '10.5',
      types: ['expense', 'transfer'],
      walletIds: [uuid(1), uuid(2)],
      priorities: ['none'],
    });
    const params = historyFilterToParams(filter);
    expect(params).toEqual({
      q: 'shop',
      from: '2026-11-01',
      to: '2026-11-30',
      min: '10.5',
      type: 'expense,transfer',
      wallet: `${uuid(1)},${uuid(2)}`,
      priority: 'none',
    });
    expect(historyFilterFromParams(params)).toEqual(filter);
    expect(historyFilterToParams(EMPTY_HISTORY_FILTER)).toEqual({});
  });

  it('drops invalid parts and keeps the rest', () => {
    expect(historyFilterFromParams({ from: 'yesterday', type: 'income' })).toEqual(
      HistoryFilterSchema.parse({ types: ['income'] }),
    );
    expect(historyFilterFromParams({ from: '2026-11-05', to: '2026-11-01' })).toEqual(
      HistoryFilterSchema.parse({ from: '2026-11-05' }),
    );
    expect(historyFilterFromParams({ type: 'income,bogus', q: ['a', 'b'] })).toEqual(
      HistoryFilterSchema.parse({ text: 'a' }),
    );
    expect(historyFilterFromParams({})).toEqual(EMPTY_HISTORY_FILTER);
  });

  it('maps local dates to UTC bounds wide enough for every zone', () => {
    expect(utcBoundsOf('2026-11-11', '2026-11-12')).toEqual({
      fromAt: '2026-11-10T10:00:00.000Z',
      toAt: '2026-11-13T11:59:59.999Z',
    });
    expect(utcBoundsOf(null, null)).toEqual({ fromAt: null, toAt: null });
  });
});
