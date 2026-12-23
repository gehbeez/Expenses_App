// EP-049: one loader for reports, and the incomplete-report count (ADR-018, ADR-022, INV-D17).
import {
  EMPTY_HISTORY_FILTER,
  type Refund,
  type Transaction,
  type Wallet,
  KNOWN_SCHEMA_VERSIONS,
} from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  budgetMonth,
  createWallet,
  dashboard,
  drillDownFilter,
  historyFilterFromParams,
  historyFilterToParams,
  loadAnalyticsData,
  openTransactionEditor,
  saveTransaction,
  statisticsView,
  updateWallet,
  walletClassificationOf,
  walletDetail,
  type OpenProfile,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

/** A transaction schema version only a newer app writes (ADR-018). */
const NEWER = KNOWN_SCHEMA_VERSIONS.transactions + 1;

const PERIOD = { from: '2026-11-01', to: '2026-11-30' };

const tx = (n: number, over: Partial<Transaction> = {}): Transaction =>
  ({
    id: uuid(n),
    schemaVersion: 2,
    deletedAt: null,
    occurredAt: '2026-11-05T09:00:00.000Z',
    occurredLocalDate: '2026-11-05',
    kind: 'expense',
    status: 'posted',
    amountMinor: 1000,
    currency: 'SAR',
    walletId: uuid(1),
    categoryId: uuid(9),
    priority: null,
    affectsBalance: true,
    inReports: true,
    transferId: null,
    ...over,
  }) as Transaction;

const refund = (n: number, over: Partial<Refund> = {}): Refund =>
  ({
    id: uuid(n),
    schemaVersion: 1,
    deletedAt: null,
    occurredAt: '2026-11-06T09:00:00.000Z',
    occurredLocalDate: '2026-11-06',
    status: 'posted',
    walletId: uuid(1),
    originalTransactionId: null,
    categoryId: uuid(9),
    appliedCurrency: 'SAR',
    appliedAmountMinor: 200,
    inReports: true,
    affectsBalance: true,
    ...over,
  }) as Refund;

/** A session whose reads are counted, holding the given records. */
function fakeProfile(transactions: Transaction[], refunds: Refund[]) {
  const calls: Record<string, number> = {};
  const count = (name: string) => {
    calls[name] = (calls[name] ?? 0) + 1;
  };
  const page = <T>(items: T[]) => Promise.resolve({ items, next: null });
  const session = {
    wallets: {
      list: () => {
        count('wallets');
        return Promise.resolve([
          { id: uuid(1), currency: 'SAR', deletedAt: null },
          { id: uuid(2), currency: 'SAR', deletedAt: '2026-11-01T00:00:00.000Z' },
        ] as Wallet[]);
      },
      dayTotals: () => {
        count('dayTotals');
        return Promise.resolve([]);
      },
    },
    transactions: {
      listByOccurred: () => {
        count('transactions');
        return page(transactions);
      },
      get: () => Promise.resolve(null),
    },
    refunds: {
      listByOccurred: () => {
        count('refunds');
        return page(refunds);
      },
    },
    budgets: {
      list: () => {
        count('budgets');
        return Promise.resolve([]);
      },
    },
    categories: {
      list: () => {
        count('categories');
        return Promise.resolve([]);
      },
    },
    // The S16 report settings are read on every load (EP-024): a few small keys, not a need.
    settings: { get: () => Promise.resolve(null), syncMeta: () => Promise.resolve(null) },
    profileSettings: { get: () => Promise.resolve(null) },
  };
  return { open: { profile: {}, session } as unknown as OpenProfile, calls };
}

describe('loadAnalyticsData (EP-049)', () => {
  it('reads each declared need once, and nothing else', async () => {
    const { open, calls } = fakeProfile([tx(1)], [refund(2)]);
    const data = await loadAnalyticsData(open, ['wallets', 'transactions', 'refunds'], PERIOD);
    expect(calls).toEqual({ wallets: 1, transactions: 1, refunds: 1 });
    expect(data.wallets.map((w) => w.id)).toEqual([uuid(1)]);
    expect(data.transactions).toHaveLength(1);
    expect(data.refunds).toHaveLength(1);
    expect([data.budgets, data.categories, data.dayTotals]).toEqual([[], [], []]);
  });

  it('refuses dated needs without a period', async () => {
    const { open } = fakeProfile([], []);
    await expect(loadAnalyticsData(open, ['transactions'])).rejects.toThrow('period');
  });

  it('leaves out and counts records a newer app wrote (INV-D17)', async () => {
    const { open } = fakeProfile(
      [
        tx(1),
        tx(2, { schemaVersion: NEWER }), // written by a newer app (ADR-018)
        tx(3, { kind: 'loanPayment' as Transaction['kind'] }),
        tx(4, { schemaVersion: NEWER, occurredLocalDate: '2026-12-01' }), // outside the period
      ],
      [refund(5), refund(6, { schemaVersion: KNOWN_SCHEMA_VERSIONS.refunds + 1 })],
    );
    const data = await loadAnalyticsData(open, ['transactions', 'refunds'], PERIOD);
    expect(data.transactions.map((t) => t.id)).toEqual([uuid(1)]);
    expect(data.refunds.map((r) => r.refundId)).toEqual([uuid(5)]);
    expect(data.unreadable).toBe(3);
  });
});

describe('S02, S08 and S10 on the shared loader (INV-D12)', () => {
  it('agree on the month and report nothing unreadable for this app’s own records', async () => {
    const { deps, active } = await onboardedProfile();
    const cash = await createWallet(
      deps,
      active,
      { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
      uuid(0xd001),
    );
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
    const salary = editor.categories.income.find((o) => o.category.seedKey === 'salary')!;
    const add = async (over: Partial<TransactionForm>, key: number) => {
      const fresh = await openTransactionEditor(deps, active, { action: 'create' });
      return saveTransaction(
        deps,
        active,
        fresh,
        { ...fresh.form, walletId: cash.id, ...over },
        uuid(key),
      );
    };
    await add({ amount: '40', categoryId: groceries.category.id }, 0xd002);
    await add({ type: 'income', amount: '300', categoryId: salary.category.id }, 0xd003);

    const home = await dashboard(deps, active, { kind: 'month' }, 'SAR');
    const stats = await statisticsView(deps, active, {
      range: { kind: 'thisMonth' },
      currency: 'SAR',
      walletIds: [],
      categoryIds: [],
      unit: 'day',
    });
    const month = await budgetMonth(active, '2026-11');
    expect(home.summary).toMatchObject({ incomeMinor: 30000, expenseMinor: 4000 });
    expect(stats.stats).toMatchObject({ incomeMinor: 30000, expenseMinor: 4000 });
    expect([home.unreadable, stats.unreadable, month.unreadable]).toEqual([0, 0, 0]);
  });
});

describe('wallet classification on S07 (ADR-026, EP-051 D1)', () => {
  it('saves only offered fields, adds none to an untouched wallet, and posts nothing', async () => {
    const { deps, active } = await onboardedProfile();
    const create = (name: string, type: string, key: number) =>
      createWallet(deps, active, { name, type, currency: 'SAR', openingBalance: '10' }, uuid(key));
    const other = await create('Savings', 'other', 0xd101);
    const card = await create('Card', 'credit', 0xd102);
    const untouched = await updateWallet(deps, active, other, { name: 'Savings', type: 'other' });
    expect('includeInAvailableCash' in untouched || 'isRestricted' in untouched).toBe(false);

    const marked = await updateWallet(deps, active, untouched, {
      name: 'Savings',
      type: 'other',
      includeInAvailableCash: true,
      isRestricted: true,
    });
    expect(walletClassificationOf(marked)).toEqual({
      includeInAvailableCash: true,
      isRestricted: true,
    });
    // Becoming a bank wallet drops the `other`-only choice, keeps restricted.
    const bank = await updateWallet(deps, active, marked, { name: 'Savings', type: 'bank' });
    expect(walletClassificationOf(bank)).toEqual({
      includeInAvailableCash: false,
      isRestricted: true,
    });
    // A credit wallet takes neither.
    const cardSaved = await updateWallet(deps, active, card, {
      name: 'Card',
      type: 'credit',
      includeInAvailableCash: true,
      isRestricted: true,
    });
    expect(walletClassificationOf(cardSaved)).toEqual({
      includeInAvailableCash: false,
      isRestricted: false,
    });
    const detail = await walletDetail(active, other.id);
    expect(detail.balanceMinor).toBe(1000);
    expect(detail.history).toHaveLength(1);
  });
});

describe('shared filter links (EP-052)', () => {
  it('keeps old links working and round-trips the currency facet', () => {
    // A link S02 built before EP-052: no currency, same result as before.
    const old = historyFilterFromParams({ from: '2026-11-01', to: '2026-11-30', type: 'expense' });
    expect(old).toEqual({
      ...EMPTY_HISTORY_FILTER,
      from: '2026-11-01',
      to: '2026-11-30',
      types: ['expense'],
    });
    const drill = drillDownFilter({ from: '2026-11-01', to: '2026-11-30' }, 'SAR', {
      categoryIds: [uuid(9)],
    });
    expect(historyFilterToParams(drill)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      category: uuid(9),
      currency: 'SAR',
    });
    expect(historyFilterFromParams(historyFilterToParams(drill))).toEqual(drill);
    // An unknown currency is dropped, the rest of the link still applies.
    expect(historyFilterFromParams({ currency: 'XXQ', type: 'income' })).toEqual({
      ...EMPTY_HISTORY_FILTER,
      types: ['income'],
    });
  });
});
