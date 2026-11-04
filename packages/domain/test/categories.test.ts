import type { Category, CurrencyCode, Transaction } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  categoryTree,
  expandCategoryIds,
  isCategoryArchived,
  mainCategoryOf,
  rollUpByCategory,
} from '../src/index.ts';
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

function category(n: number, over: Partial<Category> = {}): Category {
  return {
    ...meta(uuid(n)),
    kind: 'expense',
    name: `Category ${n}`,
    seedKey: null,
    parentId: null,
    icon: null,
    color: null,
    sortOrder: n,
    archivedAt: null,
    ...over,
  };
}

const FOOD = uuid(1);
const GROCERIES = uuid(2);
const RESTAURANTS = uuid(3);
const COFFEE = uuid(4);
const RENT = uuid(5);
const SALARY = uuid(6);

const CATEGORIES: Category[] = [
  category(1, { name: 'Food & dining' }),
  category(2, { name: 'Groceries', parentId: FOOD }),
  category(3, { name: 'Restaurants', parentId: FOOD, sortOrder: 0 }),
  category(4, { name: 'Coffee shops', parentId: FOOD }),
  category(5, { name: 'Rent', sortOrder: 0 }),
  category(6, { name: 'Salary', kind: 'income' }),
];

let next = 0x100;
function tx(categoryId: string | null, amountMinor: number, over: Partial<Transaction> = {}) {
  return {
    ...meta(uuid(next++)),
    occurredAt: '2026-11-04T09:00:00.000Z',
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: '2026-11-04',
    kind: 'expense',
    walletId: uuid(0x50),
    categoryId,
    amountMinor,
    currency: 'SAR',
    note: null,
    priority: null,
    affectsBalance: true,
    inReports: true,
    status: 'posted',
    transferId: null,
    ...over,
  } satisfies Transaction;
}

describe('categoryTree (ADR-017)', () => {
  it('lists main categories with their subcategories, both in list order', () => {
    const tree = categoryTree(CATEGORIES, 'expense');
    expect(tree.map((n) => n.category.name)).toEqual(['Rent', 'Food & dining']);
    expect(tree[1]?.children.map((c) => c.name)).toEqual([
      'Restaurants',
      'Groceries',
      'Coffee shops',
    ]);
    expect(categoryTree(CATEGORIES, 'income').map((n) => n.category.name)).toEqual(['Salary']);
  });

  it('shows a subcategory whose parent is gone as a main category, and hides deleted ones', () => {
    const orphan = category(7, { name: 'Orphan', parentId: uuid(99) });
    const gone = category(8, { name: 'Gone', deletedAt: ISSUED_AT });
    const tree = categoryTree([...CATEGORIES, orphan, gone], 'expense');
    expect(tree.map((n) => n.category.name)).toContain('Orphan');
    expect(tree.map((n) => n.category.name)).not.toContain('Gone');
  });
});

describe('category helpers', () => {
  const byId = new Map(CATEGORIES.map((c) => [c.id, c]));

  it('finds the main category and expands a main category to its subcategories', () => {
    expect(mainCategoryOf(COFFEE, byId)).toBe(FOOD);
    expect(mainCategoryOf(FOOD, byId)).toBe(FOOD);
    expect(new Set(expandCategoryIds([FOOD], CATEGORIES))).toEqual(
      new Set([FOOD, GROCERIES, RESTAURANTS, COFFEE]),
    );
    expect(expandCategoryIds([COFFEE], CATEGORIES)).toEqual([COFFEE]);
  });

  it('treats a subcategory of an archived main category as archived', () => {
    const archived = new Map(
      CATEGORIES.map((c) => [c.id, c.id === FOOD ? { ...c, archivedAt: ISSUED_AT } : c]),
    );
    expect(isCategoryArchived(COFFEE, archived)).toBe(true);
    expect(isCategoryArchived(RENT, archived)).toBe(false);
    expect(isCategoryArchived(uuid(99), archived)).toBe(true);
  });
});

describe('rollUpByCategory (ADR-017)', () => {
  it('adds direct and subcategory amounts once each: 500 + 300 + 100 + 200 = 1,100', () => {
    const totals = rollUpByCategory(
      [
        tx(GROCERIES, 50000),
        tx(RESTAURANTS, 30000),
        tx(COFFEE, 10000),
        tx(FOOD, 20000),
        tx(RENT, 400000),
        tx(SALARY, 900000, { kind: 'income' }),
        tx(null, 700),
      ],
      CATEGORIES,
      'expense',
    );
    expect(totals).toEqual([
      {
        categoryId: RENT,
        currency: 'SAR',
        directMinor: 400000,
        totalMinor: 400000,
        subcategories: [],
      },
      {
        categoryId: FOOD,
        currency: 'SAR',
        directMinor: 20000,
        totalMinor: 110000,
        subcategories: [
          { categoryId: GROCERIES, totalMinor: 50000 },
          { categoryId: RESTAURANTS, totalMinor: 30000 },
          { categoryId: COFFEE, totalMinor: 10000 },
        ],
      },
    ]);
    const food = totals[1]!;
    const subs = food.subcategories.reduce((sum, s) => sum + s.totalMinor, 0);
    expect(food.directMinor + subs).toBe(food.totalMinor);
  });

  it('keeps currencies apart and skips voided and not-in-reports entries', () => {
    const totals = rollUpByCategory(
      [
        tx(GROCERIES, 100),
        tx(GROCERIES, 200, { currency: 'USD' as CurrencyCode }),
        tx(GROCERIES, 999, { status: 'void' }),
        tx(GROCERIES, 888, { inReports: false }),
      ],
      CATEGORIES,
      'expense',
    );
    expect(totals.map((t) => [t.currency, t.totalMinor])).toEqual([
      ['SAR', 100],
      ['USD', 200],
    ]);
  });
});
