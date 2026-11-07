import type { Category, Transaction } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import { statistics, type StatisticsInput } from '../src/index.ts';
import { DEVICE, ISSUED_AT, OWNER, uuid } from './ledgerFixtures.ts';

const meta = (id: string) => ({
  id,
  ownerId: OWNER,
  createdAt: ISSUED_AT,
  updatedAt: ISSUED_AT,
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
});
const category = (
  n: number,
  kind: 'income' | 'expense',
  parent: number | null = null,
): Category => ({
  ...meta(uuid(n)),
  schemaVersion: 2,
  kind,
  name: `C${n}`,
  seedKey: null,
  parentId: parent === null ? null : uuid(parent),
  icon: null,
  color: null,
  sortOrder: n,
  archivedAt: null,
});
const FOOD = 1;
const COFFEE = 2;
const RENT = 3;
const SALARY = 4;
const CATEGORIES = [
  category(FOOD, 'expense'),
  category(COFFEE, 'expense', FOOD),
  category(RENT, 'expense'),
  category(SALARY, 'income'),
];
let next = 0x700;
const tx = (
  date: string,
  kind: 'income' | 'expense',
  cat: number,
  amountMinor: number,
  over: Partial<Transaction> = {},
): Transaction => ({
  ...meta(uuid(next++)),
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
  kind,
  walletId: uuid(0x50),
  categoryId: uuid(cat),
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
const base = (over: Partial<StatisticsInput>): StatisticsInput => ({
  currency: 'SAR',
  period: { from: '2026-11-01', to: '2026-11-30' },
  transactions: [],
  categories: CATEGORIES,
  walletIds: [],
  categoryIds: [],
  firstDate: '2026-01-01',
  today: '2026-12-31',
  unit: 'day',
  ...over,
});

describe('statistics (S10, EP-014)', () => {
  it('ranks income and expense by main category, largest first, with subcategories', () => {
    const s = statistics(
      base({
        transactions: [
          tx('2026-11-02', 'expense', COFFEE, 3000),
          tx('2026-11-03', 'expense', FOOD, 2000),
          tx('2026-11-04', 'expense', RENT, 90000),
          tx('2026-11-05', 'income', SALARY, 500000),
          tx('2026-11-06', 'expense', RENT, 999, { status: 'void' }),
          tx('2026-11-06', 'expense', RENT, 888, { currency: 'USD' }),
        ],
      }),
    );
    expect(s.expense.map((c) => [c.categoryId, c.totalMinor])).toEqual([
      [uuid(RENT), 90000],
      [uuid(FOOD), 5000],
    ]);
    expect(s.expense[1]?.subcategories).toEqual([{ categoryId: uuid(COFFEE), totalMinor: 3000 }]);
    expect(s.income.map((c) => c.totalMinor)).toEqual([500000]);
    expect([s.incomeMinor, s.expenseMinor, s.netMinor]).toEqual([500000, 95000, 405000]);
  });

  it('averages over covered days only: no invented zeroes before the data or in the future', () => {
    // Data starts 16 Nov, today is 20 Nov: 5 covered days.
    const s = statistics(
      base({
        transactions: [
          tx('2026-11-16', 'expense', RENT, 1000),
          tx('2026-11-20', 'expense', RENT, 1001),
        ],
        firstDate: '2026-11-16',
        today: '2026-11-20',
      }),
    );
    expect(s.coverage).toEqual({ from: '2026-11-16', to: '2026-11-20' });
    expect(s.daily).toEqual({ incomeMinor: 0, expenseMinor: 400 }); // 2001 / 5 = 400.2
    // 5 of 30 days = 1/6 month: 2001 * 6 = 12006.
    expect(s.monthly).toEqual({ incomeMinor: 0, expenseMinor: 12006 });
    expect(s.buckets).toHaveLength(5);
    expect(s.buckets[0]).toEqual({
      from: '2026-11-16',
      to: '2026-11-16',
      incomeMinor: 0,
      expenseMinor: 1000,
    });
  });

  it('D7: an average beyond the safe integer range is null, and totals are unchanged', () => {
    // One covered day of the largest amount: the monthly average would be about 30 times it.
    const s = statistics(
      base({
        period: { from: '2026-11-01', to: '2026-11-01' },
        transactions: [tx('2026-11-01', 'income', SALARY, 9_007_199_254_740_991)],
        firstDate: '2026-11-01',
        today: '2026-11-01',
      }),
    );
    expect(s.incomeMinor).toBe(9_007_199_254_740_991);
    expect(s.daily).toEqual({ incomeMinor: 9_007_199_254_740_991, expenseMinor: 0 });
    expect(s.monthly).toEqual({ incomeMinor: null, expenseMinor: 0 });
  });

  it('counts partial months by their share of days across month ends and leap years', () => {
    // 15 Jan to 29 Feb 2028: 17/31 + 29/29 months.
    const s = statistics(
      base({
        period: { from: '2028-01-15', to: '2028-02-29' },
        transactions: [tx('2028-02-01', 'expense', RENT, 154800)],
        firstDate: '2020-01-01',
        today: '2030-01-01',
        unit: 'month',
      }),
    );
    // 154800 / (17/31 + 1) = 154800 * 31 / 48 = 99975
    expect(s.monthly?.expenseMinor).toBe(99975);
    expect(s.buckets.map((b) => [b.from, b.to, b.expenseMinor])).toEqual([
      ['2028-01-15', '2028-01-31', 0],
      ['2028-02-01', '2028-02-29', 154800],
    ]);
  });

  it('uses Sunday weeks clipped to the coverage', () => {
    const s = statistics(base({ unit: 'week', today: '2026-11-11' }));
    expect(s.buckets.map((b) => [b.from, b.to])).toEqual([
      ['2026-11-01', '2026-11-07'],
      ['2026-11-08', '2026-11-11'],
    ]);
  });

  it('filters by wallet and categories and reports no averages without data', () => {
    const other = uuid(0x51);
    const s = statistics(
      base({
        transactions: [
          tx('2026-11-02', 'expense', RENT, 100),
          tx('2026-11-02', 'expense', RENT, 200, { walletId: other }),
        ],
        walletIds: [other],
        categoryIds: [uuid(RENT)],
      }),
    );
    expect(s.expenseMinor).toBe(200);
    const none = statistics(base({ firstDate: null }));
    expect([none.coverage, none.daily, none.monthly, none.buckets]).toEqual([null, null, null, []]);
    const future = statistics(base({ today: '2026-10-31' }));
    expect(future.coverage).toBeNull();
  });
});
