// EP-048 (ADR-022): a transaction split across categories posts one entry, and every report counts
// each of its lines once.
import type { Budget, Category, Refund, Transaction } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  allocateByLargestRemainder,
  applyLedgerCommand,
  budgetBreakdown,
  budgetOverview,
  categoryLines,
  changeClass,
  emptyLedger,
  matchesHistoryFilter,
  matchingAmount,
  refundLines,
  rollUpByCategory,
  statistics,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import {
  DEVICE,
  ISSUED_AT,
  OWNER,
  WHEN,
  command,
  expense,
  failureCode,
  ok,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const ids = sequentialIds(0x300000);
const FOOD = uuid(0x601);
const GROCERIES = uuid(0x602); // under FOOD
const HOUSEHOLD = uuid(0x603);
const RENT = uuid(0x604);
const TX = uuid(0x700);

const lines = (...parts: [string, number][]) =>
  parts.map(([categoryId, amountMinor]) => ({ categoryId, amountMinor, note: null }));

function started(): LedgerState {
  let state = emptyLedger([wallet(1, 'SAR')]);
  state = ok(state, opening(1, 100000), ids).state;
  return state;
}
const split = (amountMinor = 4200, allocations = lines([GROCERIES, 3000], [HOUSEHOLD, 1200])) =>
  expense(0x700, 1, amountMinor, { allocations });

describe('allocateByLargestRemainder', () => {
  it('splits exactly, giving the leftover units to the largest remainders', () => {
    expect(allocateByLargestRemainder(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateByLargestRemainder(1, [3000, 1200])).toEqual([1, 0]);
    expect(allocateByLargestRemainder(1000, [3000, 1200])).toEqual([714, 286]);
    expect(allocateByLargestRemainder(7, [1, 2, 4])).toEqual([1, 2, 4]);
    expect(allocateByLargestRemainder(0, [5, 5])).toEqual([0, 0]);
  });

  it('always adds up to the total, even near the largest amounts', () => {
    const total = Number.MAX_SAFE_INTEGER;
    const parts = allocateByLargestRemainder(total, [3, 7, 11, 13]);
    expect(parts.reduce((s, p) => s + p, 0)).toBe(total);
    for (let t = 0; t < 200; t += 1) {
      const p = allocateByLargestRemainder(t, [17, 5, 9]);
      expect(p.reduce((s, x) => s + x, 0)).toBe(t);
    }
  });

  it('breaks a tie in favour of the earlier line', () => {
    expect(allocateByLargestRemainder(1, [1, 1])).toEqual([1, 0]);
    expect(allocateByLargestRemainder(3, [1, 1])).toEqual([2, 1]);
  });
});

describe('a split transaction in the ledger (ADR-022)', () => {
  it('posts one entry for the full amount, stored at schema version 3', () => {
    const { state, outcome } = ok(started(), split(), ids);
    expect(outcome.entries).toHaveLength(1);
    expect(outcome.entries[0]?.deltaMinor).toBe(-4200);
    expect(walletBalance(state.entries, uuid(1))).toBe(100000 - 4200);
    const t = state.transactions.get(TX);
    expect(t?.schemaVersion).toBe(3);
    expect(t?.categoryId).toBeNull();
    expect(t?.allocations).toHaveLength(2);
  });

  it('keeps a plain transaction at version 2', () => {
    const { state } = ok(started(), expense(0x700, 1, 100, { categoryId: RENT }), ids);
    expect(state.transactions.get(TX)?.schemaVersion).toBe(2);
  });

  it('refuses lines that do not add up, repeat a category or sit beside a category', () => {
    const s = started();
    expect(failureCode(s, split(4201), ids)).toBe('VALIDATION_ERROR');
    expect(failureCode(s, split(4000, lines([GROCERIES, 2000], [GROCERIES, 2000])), ids)).toBe(
      'VALIDATION_ERROR',
    );
    expect(
      failureCode(
        s,
        expense(0x700, 1, 4200, {
          categoryId: RENT,
          allocations: lines([GROCERIES, 3000], [HOUSEHOLD, 1200]),
        }),
        ids,
      ),
    ).toBe('VALIDATION_ERROR');
    expect(failureCode(s, split(4200, lines([GROCERIES, 4200])), ids)).toBe('VALIDATION_ERROR');
  });

  it('changes lines without posting, and a retry changes nothing more', () => {
    let state = ok(started(), split(), ids).state;
    const entries = state.entries.length;
    const annotate = command(
      'transaction.annotate',
      {
        transactionId: TX,
        categoryId: null,
        allocations: lines([GROCERIES, 2000], [HOUSEHOLD, 2200]),
        note: null,
        priority: null,
      },
      { expectedVersion: 0, key: uuid(0x7a0) },
    );
    const first = ok(state, annotate, ids);
    state = first.state;
    expect(state.entries).toHaveLength(entries);
    expect(state.transactions.get(TX)?.version).toBe(1);
    expect(state.transactions.get(TX)?.allocations?.[1]?.amountMinor).toBe(2200);
    // No earlier lines are kept in a revision (EP-048): a lines-only change adds none.
    expect(first.outcome.revisions ?? []).toHaveLength(0);
    const again = ok(state, annotate, ids);
    expect(again.state).toBe(state);
  });

  it('refuses annotate lines that do not add up to the stored amount', () => {
    const state = ok(started(), split(), ids).state;
    const annotate = command(
      'transaction.annotate',
      {
        transactionId: TX,
        categoryId: null,
        allocations: lines([GROCERIES, 2000], [HOUSEHOLD, 2000]),
        note: null,
        priority: null,
      },
      { expectedVersion: 0 },
    );
    expect(failureCode(state, annotate, ids)).toBe('VALIDATION_ERROR');
  });

  it('turns a split back into one category, and back to version 2', () => {
    let state = ok(started(), split(), ids).state;
    state = ok(
      state,
      command(
        'transaction.annotate',
        { transactionId: TX, categoryId: RENT, note: null, priority: null },
        { expectedVersion: 0 },
      ),
      ids,
    ).state;
    const t = state.transactions.get(TX);
    expect(t?.allocations).toBeUndefined();
    expect(t?.categoryId).toBe(RENT);
    expect(t?.schemaVersion).toBe(2);
  });

  it('a new amount is a ledger edit that carries the new lines', () => {
    let state = ok(started(), split(), ids).state;
    const stored = state.transactions.get(TX) as Transaction;
    const payload = {
      transactionId: TX,
      kind: 'expense' as const,
      walletId: uuid(1),
      categoryId: null,
      amountMinor: 5000,
      allocations: lines([GROCERIES, 3000], [HOUSEHOLD, 2000]),
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      ...WHEN,
    };
    expect(changeClass(stored, payload)).toBe('ledger');
    expect(
      changeClass(stored, { ...payload, amountMinor: 4200, allocations: stored.allocations }),
    ).toBe('none');
    expect(
      changeClass(stored, {
        ...payload,
        amountMinor: 4200,
        allocations: lines([GROCERIES, 1000], [HOUSEHOLD, 3200]),
      }),
    ).toBe('metadata');
    state = ok(state, command('transaction.revise', payload, { expectedVersion: 0 }), ids).state;
    expect(walletBalance(state.entries, uuid(1))).toBe(100000 - 5000);
    expect(state.transactions.get(TX)?.allocations?.[1]?.amountMinor).toBe(2000);
  });
});

// Reports ------------------------------------------------------------------------------------

const meta = (id: string) => ({
  id,
  ownerId: OWNER,
  createdAt: ISSUED_AT,
  updatedAt: ISSUED_AT,
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
});
const category = (id: string, parent: string | null = null): Category => ({
  ...meta(id),
  kind: 'expense',
  name: id,
  seedKey: null,
  parentId: parent,
  icon: null,
  color: null,
  sortOrder: 0,
  archivedAt: null,
});
const CATEGORIES = [category(FOOD), category(GROCERIES, FOOD), category(HOUSEHOLD), category(RENT)];
const tx = (over: Partial<Transaction>): Transaction => ({
  ...meta(uuid(0x800)),
  schemaVersion: 3,
  occurredAt: '2026-11-10T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-10',
  kind: 'expense',
  walletId: uuid(1),
  categoryId: null,
  amountMinor: 4200,
  currency: 'SAR',
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  transferId: null,
  allocations: lines([GROCERIES, 3000], [HOUSEHOLD, 1200]),
  ...over,
});
const SPLIT = tx({});
const PLAIN = tx({
  id: uuid(0x801),
  schemaVersion: 2,
  categoryId: FOOD,
  amountMinor: 500,
  allocations: undefined,
});
const NOV = { from: '2026-11-01', to: '2026-11-30' };
const budget = (n: number, categoryIds: string[]): Budget => ({
  ...meta(uuid(0x900 + n)),
  name: `B${n}`,
  currency: 'SAR',
  limitMinor: 10000,
  categoryIds,
  period: 'month',
  archivedAt: null,
});
const refund = (over: Partial<Refund>): Refund => ({
  ...meta(uuid(0xa00)),
  occurredAt: '2026-11-12T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-12',
  walletId: uuid(1),
  originalTransactionId: SPLIT.id,
  categoryId: null,
  amountMinor: 1000,
  currency: 'SAR',
  appliedAmountMinor: 1000,
  appliedCurrency: 'SAR',
  rate: null,
  rateDate: null,
  note: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  ...over,
});

describe('reports count each line once (ADR-022)', () => {
  it('reads lines through one function', () => {
    expect(categoryLines(SPLIT)).toEqual([
      { categoryId: GROCERIES, amountMinor: 3000 },
      { categoryId: HOUSEHOLD, amountMinor: 1200 },
    ]);
    expect(categoryLines(PLAIN)).toEqual([{ categoryId: FOOD, amountMinor: 500 }]);
    expect(categoryLines({ ...PLAIN, categoryId: null })).toEqual([]);
    expect(matchingAmount(SPLIT, new Set([HOUSEHOLD, RENT]))).toBe(1200);
  });

  it('rolls lines up to their main category, with the total unchanged', () => {
    const totals = rollUpByCategory([SPLIT, PLAIN], CATEGORIES, 'expense');
    const food = totals.find((t) => t.categoryId === FOOD);
    expect(food?.totalMinor).toBe(3500);
    expect(food?.directMinor).toBe(500);
    expect(totals.find((t) => t.categoryId === HOUSEHOLD)?.totalMinor).toBe(1200);
    expect(totals.reduce((s, t) => s + t.totalMinor, 0)).toBe(4700);
  });

  it('a budget counts only its lines, and nested budgets once', () => {
    const food = budget(1, [FOOD]);
    const groceries = budget(2, [GROCERIES]);
    const overview = budgetOverview([food, groceries], [SPLIT, PLAIN], CATEGORIES, NOV);
    const spent = (id: string) => overview.usages.find((b) => b.budget.id === id)?.spentMinor;
    expect(spent(food.id)).toBe(3500);
    expect(spent(groceries.id)).toBe(3000);
    expect(budgetBreakdown(food, [SPLIT, PLAIN], CATEGORIES, NOV)).toEqual([
      { categoryId: GROCERIES, direct: false, spentMinor: 3000 },
      { categoryId: FOOD, direct: true, spentMinor: 500 },
    ]);
  });

  it('statistics keep the full payment, and a category filter counts only matching lines', () => {
    const base = {
      currency: 'SAR' as const,
      period: NOV,
      transactions: [SPLIT, PLAIN],
      categories: CATEGORIES,
      walletIds: [],
      firstDate: '2026-11-01',
      today: '2026-11-30',
      unit: 'day' as const,
    };
    expect(statistics({ ...base, categoryIds: [] }).expenseMinor).toBe(4700);
    const household = statistics({ ...base, categoryIds: [HOUSEHOLD] });
    expect(household.expenseMinor).toBe(1200);
    expect(household.expense.map((t) => [t.categoryId, t.totalMinor])).toEqual([[HOUSEHOLD, 1200]]);
  });

  it('a refund of a split expense is spread across its lines (D3)', () => {
    const originals = new Map([[SPLIT.id, SPLIT]]);
    const spread = refundLines([refund({})], originals);
    expect(spread.map((l) => [l.categoryId, l.amountMinor])).toEqual([
      [GROCERIES, 714],
      [HOUSEHOLD, 286],
    ]);
    // One unit goes to the larger line; nothing is dropped.
    const tiny = refundLines([refund({ amountMinor: 1, appliedAmountMinor: 1 })], originals);
    expect(tiny.map((l) => [l.categoryId, l.amountMinor])).toEqual([[GROCERIES, 1]]);
    const food = budget(1, [FOOD]);
    const overview = budgetOverview([food], [SPLIT], CATEGORIES, NOV, undefined, spread);
    expect(overview.usages[0]?.spentMinor).toBe(3000 - 714);
    const all = rollUpByCategory([SPLIT], CATEGORIES, 'expense', undefined, spread);
    expect(all.reduce((s, t) => s + t.totalMinor, 0)).toBe(4200 - 1000);
  });

  it('a category filter on S03 finds a split by any of its lines', () => {
    const filter = {
      text: '',
      from: null,
      to: null,
      types: [],
      walletIds: [],
      categoryIds: [HOUSEHOLD],
      currencies: [],
      priorities: [],
      personIds: [],
      tagIds: [],
      eventIds: [],
      merchantIds: [],
      assetIds: [],
      forPersonIds: [],
      forNotAttributed: false,
      cardIds: [],
      walletCash: null,
      debtRelated: false,
      minAmount: null,
      maxAmount: null,
    };
    const ctx = {
      exponentOf: () => 2,
      categoryLabel: (id: string) => (id === HOUSEHOLD ? 'Household' : 'Groceries'),
    };
    const item = { type: 'transaction' as const, transaction: SPLIT };
    expect(matchesHistoryFilter(item, filter as never, ctx)).toBe(true);
    expect(matchesHistoryFilter(item, { ...filter, categoryIds: [RENT] }, ctx)).toBe(false);
    expect(matchesHistoryFilter(item, { ...filter, categoryIds: [], text: 'house' }, ctx)).toBe(
      true,
    );
  });
});

describe('a split leaves the ledger as it would be without one', () => {
  it('posts the same entry as the same expense with one category', () => {
    const a = ok(started(), split(), sequentialIds(0x500000)).outcome.entries[0];
    const b = ok(
      started(),
      expense(0x700, 1, 4200, { categoryId: GROCERIES }),
      sequentialIds(0x500000),
    ).outcome.entries[0];
    expect({ ...a, id: '', createdAt: '' }).toEqual({ ...b, id: '', createdAt: '' });
  });

  it('accepts the same split again under the same key (retry)', () => {
    const cmd = split();
    const first = ok(started(), cmd, ids);
    const second = applyLedgerCommand(first.state, cmd, ids);
    expect(second.outcome.ok).toBe(true);
    expect(second.state.entries).toHaveLength(first.state.entries.length);
  });
});

describe('one read path for categories (ADR-022, plan risk 1)', () => {
  it('report code never reads a transaction’s categoryId directly', async () => {
    const { readFileSync } = await import('node:fs');
    const files = ['budgets', 'statistics', 'categories', 'dashboard', 'analytics', 'history'];
    for (const file of files) {
      const text = readFileSync(new URL(`../src/${file}.ts`, import.meta.url), 'utf8');
      expect({ file, hits: text.match(/\b(t|transaction)\.categoryId\b/g) ?? [] }).toEqual({
        file,
        hits: [],
      });
    }
  });
});
