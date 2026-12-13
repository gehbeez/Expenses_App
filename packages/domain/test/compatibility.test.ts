// ADR-018: records written by a newer app keep balances right and stay out of reports.
import type {
  Budget,
  Category,
  LedgerEntry,
  Transaction,
  Wallet,
} from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  budgetOverview,
  countsInReports,
  dashboardSummary,
  walletDayTotalsOf,
  flowTotals,
  rollUpByCategory,
  statistics,
  walletBalance,
  walletTotals,
} from '../src/index.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const NOW = '2026-11-05T09:00:00.000Z';
const CASH = uuid(1);
const FOOD = uuid(2);
const DATE = '2026-11-05';
const MONTH = { from: '2026-11-01', to: '2026-11-30' };

const meta = (n: number) => ({
  id: uuid(n),
  ownerId: uuid(0xa0),
  createdAt: NOW,
  updatedAt: NOW,
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: uuid(0xd0),
});

const wallet: Wallet = {
  ...meta(1),
  name: 'Cash',
  currency: 'SAR',
  type: 'cash',
  icon: null,
  sortOrder: 0,
  archivedAt: null,
};

const food: Category = {
  ...meta(2),
  kind: 'expense',
  name: 'Food',
  seedKey: null,
  parentId: null,
  icon: null,
  color: null,
  sortOrder: 0,
  archivedAt: null,
};

const entry = (n: number, deltaMinor: number, over: object = {}): LedgerEntry => ({
  id: uuid(n),
  ownerId: uuid(0xa0),
  createdAt: NOW,
  schemaVersion: 1,
  deviceId: uuid(0xd0),
  occurredAt: NOW,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: DATE,
  walletId: CASH,
  deltaMinor,
  currency: 'SAR',
  entryType: 'POSTING',
  sourceType: 'transaction',
  sourceId: uuid(n + 0x100),
  reversesEntryId: null,
  affectsBalance: true,
  inReports: true,
  ...over,
});

const FROM_THE_FUTURE = { entryType: 'ENTRY_FROM_THE_FUTURE', sourceType: 'sourceFromTheFuture' };

const transaction = (n: number, amountMinor: number, kind: string): Transaction =>
  ({
    ...meta(n),
    occurredAt: NOW,
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: DATE,
    kind,
    walletId: CASH,
    categoryId: FOOD,
    amountMinor,
    currency: 'SAR',
    note: null,
    priority: null,
    affectsBalance: true,
    inReports: true,
    status: 'posted',
    transferId: null,
  }) as Transaction;

const known = transaction(10, 1000, 'expense');
const future = transaction(11, 7777, 'kindFromTheFuture');
const OPTIONS = { includeBalanceExcluded: true };

describe('FC-01: balances with ledger entries of unknown types', () => {
  const entries = [
    entry(1, 10000, { entryType: 'OPENING', sourceType: 'wallet' }),
    entry(2, -1500, FROM_THE_FUTURE),
    entry(3, -999, { ...FROM_THE_FUTURE, affectsBalance: false }),
    entry(4, -1000),
  ];

  it('counts them in the wallet balance by the flag alone', () => {
    expect(walletBalance(entries, CASH)).toBe(10000 - 1500 - 1000);
  });

  it('counts them in totals and in dashboard balances, and not in income or expense', () => {
    expect(walletTotals([wallet], entries).get('SAR')).toBe(7500);
    const summary = dashboardSummary({
      currency: 'SAR',
      period: MONTH,
      wallets: [wallet],
      dayTotals: walletDayTotalsOf(entries),
      transactions: [known],
      categories: [food],
    });
    expect(summary.closingMinor).toBe(7500);
    expect(summary.expenseMinor).toBe(1000);
    expect(summary.incomeMinor).toBe(0);
  });
});

describe('FC-02: transactions of an unknown kind', () => {
  it('never count in reports', () => {
    expect(countsInReports(known, OPTIONS)).toBe(true);
    expect(countsInReports(future, OPTIONS)).toBe(false);
  });

  it('stay out of history day totals', () => {
    const items = [known, future].map((t) => ({ type: 'transaction' as const, transaction: t }));
    expect(flowTotals(items)).toEqual([
      {
        currency: 'SAR',
        incomeMinor: 0,
        expenseMinor: 1000,
        refundsMinor: 0,
        incomeReturnsMinor: 0,
      },
    ]);
  });

  it('stay out of the dashboard, buckets and priorities', () => {
    const summary = dashboardSummary({
      currency: 'SAR',
      period: MONTH,
      wallets: [wallet],
      dayTotals: [],
      transactions: [known, future],
      categories: [food],
    });
    expect(summary.expenseMinor).toBe(1000);
    expect(summary.incomeMinor).toBe(0);
    expect(summary.priorities).toEqual([{ priority: null, totalMinor: 1000 }]);
    expect(summary.buckets.reduce((sum, b) => sum + b.expenseMinor, 0)).toBe(1000);
    expect(summary.buckets.reduce((sum, b) => sum + b.incomeMinor, 0)).toBe(0);
  });

  it('stay out of statistics', () => {
    const result = statistics({
      currency: 'SAR',
      period: MONTH,
      transactions: [known, future],
      categories: [food],
      walletIds: [],
      categoryIds: [],
      firstDate: DATE,
      today: DATE,
      unit: 'day',
    });
    expect(result.expenseMinor).toBe(1000);
    expect(result.incomeMinor).toBe(0);
    expect(result.netMinor).toBe(-1000);
  });

  it('stay out of category totals and budgets', () => {
    const totals = rollUpByCategory([known, future], [food], 'expense');
    expect(totals.map((t) => t.totalMinor)).toEqual([1000]);
    const budget: Budget = {
      ...meta(20),
      name: 'Food',
      currency: 'SAR',
      limitMinor: 5000,
      categoryIds: [FOOD],
      period: 'month',
      archivedAt: null,
    };
    const overview = budgetOverview([budget], [known, future], [food], MONTH);
    expect(overview.usages[0]?.spentMinor).toBe(1000);
  });
});
