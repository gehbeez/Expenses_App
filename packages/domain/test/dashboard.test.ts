import type { LedgerEntry, Transaction, Wallet } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  walletDayTotalsOf,
  daysIn,
  dashboardSummary,
  netMovement,
  periodOf,
} from '../src/index.ts';
import { DEVICE, ISSUED_AT, OWNER, uuid } from './ledgerFixtures.ts';

describe('periodOf (EP-012)', () => {
  it('weeks run Sunday to Saturday', () => {
    expect(periodOf('week', '2026-11-04')).toEqual({ from: '2026-11-01', to: '2026-11-07' }); // Wed
    expect(periodOf('week', '2026-11-01')).toEqual({ from: '2026-11-01', to: '2026-11-07' }); // Sun
    expect(periodOf('week', '2026-11-07')).toEqual({ from: '2026-11-01', to: '2026-11-07' }); // Sat
    expect(periodOf('week', '2026-12-31')).toEqual({ from: '2026-12-27', to: '2027-01-02' });
  });

  it('months cover every day, leap years included', () => {
    expect(periodOf('month', '2026-11-04')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodOf('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(daysIn(periodOf('month', '2026-12-31'))).toBe(31);
  });
});

const meta = (id: string) => ({
  id,
  ownerId: OWNER,
  createdAt: ISSUED_AT,
  schemaVersion: 1,
  deviceId: DEVICE,
});
const wallet = (n: number, currency: 'SAR' | 'USD', deleted = false): Wallet => ({
  ...meta(uuid(n)),
  updatedAt: ISSUED_AT,
  version: 0,
  deletedAt: deleted ? ISSUED_AT : null,
  name: `W${n}`,
  currency,
  type: 'cash',
  icon: null,
  sortOrder: n,
  archivedAt: null,
});
let next = 0x500;
const entry = (
  walletId: string,
  date: string,
  deltaMinor: number,
  affectsBalance = true,
): LedgerEntry => ({
  ...meta(uuid(next++)),
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'UTC',
  occurredLocalDate: date,
  walletId,
  deltaMinor,
  currency: 'SAR',
  entryType: 'POSTING',
  sourceType: 'transaction',
  sourceId: uuid(next++),
  reversesEntryId: null,
  affectsBalance,
  inReports: true,
});
const tx = (
  date: string,
  kind: 'income' | 'expense',
  amountMinor: number,
  over: Partial<Transaction> = {},
): Transaction => ({
  ...meta(uuid(next++)),
  updatedAt: ISSUED_AT,
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'UTC',
  occurredLocalDate: date,
  kind,
  walletId: uuid(1),
  categoryId: null,
  amountMinor,
  currency: 'SAR',
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  transferId: null,
  ...over,
});

describe('dashboardSummary (S02)', () => {
  const cash = wallet(1, 'SAR');
  const gone = wallet(2, 'SAR', true);
  const usd = wallet(3, 'USD');
  const period = { from: '2026-11-01', to: '2026-11-07' };

  it('reconciles opening, closing and movement with the ledger for one currency', () => {
    const entries = [
      entry(cash.id, '2026-10-20', 100000), // before: opening
      entry(cash.id, '2026-11-02', -2500),
      entry(cash.id, '2026-11-07', 50000),
      entry(cash.id, '2026-11-08', -999), // after the period
      entry(cash.id, '2026-11-03', -700, false), // excluded from balance
      entry(gone.id, '2026-11-02', -12345), // deleted wallet
      entry(usd.id, '2026-11-02', -4000), // another currency
    ];
    const s = dashboardSummary({
      currency: 'SAR',
      period,
      wallets: [cash, gone, usd],
      dayTotals: walletDayTotalsOf(entries),
      transactions: [],
      categories: [],
    });
    expect(s.openingMinor).toBe(100000);
    expect(s.closingMinor).toBe(147500);
    expect(netMovement(s)).toBe(-2500 + 50000);
  });

  it('adds income and expense with the reporting rule, by priority and in daily buckets', () => {
    const transactions = [
      tx('2026-11-02', 'expense', 2500, { priority: 'essential' }),
      tx('2026-11-02', 'expense', 700, { affectsBalance: false }), // still reported (default)
      tx('2026-11-03', 'expense', 999, { status: 'void' }),
      tx('2026-11-05', 'income', 50000),
      tx('2026-11-05', 'expense', 100, { currency: 'USD' }),
      tx('2026-11-09', 'expense', 5000), // outside
    ];
    const s = dashboardSummary({
      currency: 'SAR',
      period,
      wallets: [cash],
      dayTotals: [],
      transactions,
      categories: [],
    });
    expect(s.incomeMinor).toBe(50000);
    expect(s.expenseMinor).toBe(3200);
    expect(s.priorities).toEqual([
      { priority: 'essential', totalMinor: 2500 },
      { priority: null, totalMinor: 700 },
    ]);
    expect(s.buckets).toHaveLength(7);
    expect(s.buckets[1]).toEqual({
      from: '2026-11-02',
      to: '2026-11-02',
      incomeMinor: 0,
      expenseMinor: 3200,
    });
    expect(s.buckets[4]?.incomeMinor).toBe(50000);
    const excluded = dashboardSummary({
      currency: 'SAR',
      period,
      wallets: [cash],
      dayTotals: [],
      transactions,
      categories: [],
      options: { includeBalanceExcluded: false },
    });
    expect(excluded.expenseMinor).toBe(2500);
  });

  it('uses weekly buckets for long ranges', () => {
    const s = dashboardSummary({
      currency: 'SAR',
      period: { from: '2026-11-01', to: '2026-12-31' },
      wallets: [cash],
      dayTotals: [],
      transactions: [tx('2026-12-31', 'expense', 100)],
      categories: [],
    });
    expect(s.buckets).toHaveLength(9);
    expect(s.buckets.at(-1)).toMatchObject({
      from: '2026-12-27',
      to: '2026-12-31',
      expenseMinor: 100,
    });
  });
});
