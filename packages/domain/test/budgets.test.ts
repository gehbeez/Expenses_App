import type { Budget, Category, Transaction } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  budgetBreakdown,
  budgetOverlaps,
  budgetOverview,
  budgetStatus,
  utilizationOf,
} from '../src/index.ts';
import { DEVICE, ISSUED_AT, OWNER, uuid } from './ledgerFixtures.ts';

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
const category = (n: number, parent: number | null = null): Category => ({
  ...meta(uuid(n)),
  kind: 'expense',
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
const CATEGORIES = [category(FOOD), category(COFFEE, FOOD), category(RENT)];
const budget = (
  n: number,
  categoryIds: number[],
  limitMinor: number,
  over: Partial<Budget> = {},
): Budget => ({
  ...meta(uuid(0x100 + n)),
  name: `B${n}`,
  currency: 'SAR',
  limitMinor,
  categoryIds: categoryIds.map(uuid),
  period: 'month',
  archivedAt: null,
  ...over,
});
let next = 0x900;
const spend = (cat: number, amountMinor: number, over: Partial<Transaction> = {}): Transaction => ({
  ...meta(uuid(next++)),
  schemaVersion: 2,
  occurredAt: '2026-11-10T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-10',
  kind: 'expense',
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
const NOV = { from: '2026-11-01', to: '2026-11-30' };

describe('budget status (ADR-006)', () => {
  it('warns from 80% and is exceeded from 100%', () => {
    expect(budgetStatus(utilizationOf(79999, 100000))).toBe('onTrack');
    expect(budgetStatus(utilizationOf(80000, 100000))).toBe('approaching');
    expect(budgetStatus(utilizationOf(99999, 100000))).toBe('approaching');
    expect(budgetStatus(utilizationOf(100000, 100000))).toBe('exceeded');
    expect(utilizationOf(0, 100)).toBe(0);
    expect(utilizationOf(Number.MAX_SAFE_INTEGER, 1)).toBeGreaterThan(0);
  });
});

describe('budgetOverview (EP-013)', () => {
  it('AT-05: a 1,000 SAR food budget with 850 SAR spent is 85% and approaching', () => {
    const { usages } = budgetOverview(
      [budget(1, [FOOD], 100000)],
      [spend(FOOD, 50000), spend(COFFEE, 35000)],
      CATEGORIES,
      NOV,
    );
    expect(usages[0]).toMatchObject({
      spentMinor: 85000,
      remainingMinor: 15000,
      utilizationBp: 8500,
      status: 'approaching',
      nested: false,
    });
  });

  it('counts only eligible expenses of the month and currency', () => {
    const { usages } = budgetOverview(
      [budget(1, [FOOD], 100000)],
      [
        spend(FOOD, 1000),
        spend(FOOD, 2000, { status: 'void' }),
        spend(FOOD, 3000, { inReports: false }),
        spend(FOOD, 4000, { currency: 'USD' }),
        spend(FOOD, 5000, { occurredLocalDate: '2026-12-01' }),
        spend(FOOD, 6000, { kind: 'income' }),
        spend(RENT, 7000),
        spend(FOOD, 8000, { affectsBalance: false }), // excluded from balance, still reported
      ],
      CATEGORIES,
      NOV,
    );
    expect(usages[0]?.spentMinor).toBe(9000);
  });

  it('EP-082: breakdown lines add up to spent, each transaction once', () => {
    const food = budget(1, [FOOD], 100000);
    const transactions = [
      spend(FOOD, 10000),
      spend(FOOD, 500),
      spend(COFFEE, 15000),
      spend(RENT, 300000), // outside the budget
      spend(COFFEE, 700, { inReports: false }),
      spend(COFFEE, 800, { occurredLocalDate: '2026-12-01' }),
      spend(COFFEE, 900, { currency: 'USD' }),
    ];
    const lines = budgetBreakdown(food, transactions, CATEGORIES, NOV);
    expect(lines).toEqual([
      { categoryId: uuid(COFFEE), direct: false, spentMinor: 15000 },
      { categoryId: uuid(FOOD), direct: true, spentMinor: 10500 },
    ]);
    const [usage] = budgetOverview([food], transactions, CATEGORIES, NOV).usages;
    expect(lines.reduce((sum, l) => sum + l.spentMinor, 0)).toBe(usage?.spentMinor);
  });

  it('never counts a nested subcategory budget twice in the totals', () => {
    const food = budget(1, [FOOD], 100000);
    const coffee = budget(2, [COFFEE], 20000);
    const rent = budget(3, [RENT], 300000);
    const archived = budget(4, [RENT], 999, { archivedAt: ISSUED_AT });
    const overview = budgetOverview(
      [food, coffee, rent, archived],
      [spend(COFFEE, 15000), spend(FOOD, 10000), spend(RENT, 300000)],
      CATEGORIES,
      NOV,
    );
    expect(overview.usages.map((u) => [u.budget.name, u.spentMinor, u.nested])).toEqual([
      ['B1', 25000, false],
      ['B2', 15000, true],
      ['B3', 300000, false],
    ]);
    expect(overview.totals).toEqual([
      { currency: 'SAR', budgetedMinor: 400000, spentMinor: 325000, leftMinor: 75000 },
    ]);
  });

  it('finds overlapping budgets through the hierarchy', () => {
    const food = budget(1, [FOOD], 100000);
    const rent = budget(3, [RENT], 300000);
    expect(
      budgetOverlaps(
        { id: 'new', categoryIds: [uuid(COFFEE)], currency: 'SAR' },
        [food, rent],
        CATEGORIES,
      ),
    ).toEqual([food]);
    expect(
      budgetOverlaps(
        { id: food.id, categoryIds: food.categoryIds, currency: 'SAR' },
        [food, rent],
        CATEGORIES,
      ),
    ).toEqual([]);
  });
});
