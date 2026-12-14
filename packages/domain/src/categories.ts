// Category hierarchy rules (ADR-017): two levels, roll-up totals without double counting.
import type {
  Category,
  CategoryKind,
  CurrencyCode,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { categoryLines } from './allocations.ts';
import { DEFAULT_REPORTING, countsInReports, type ReportingOptions } from './history.ts';
import type { RefundLine } from './refunds.ts';
import { checkedAdd, checkedSubtract } from './money.ts';

export interface CategoryNode {
  category: Category;
  /** Subcategories in list order. */
  children: Category[];
}

const byOrder = (a: Category, b: Category) =>
  a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Main categories with their subcategories, both in list order. A category whose parent is
 * missing (deleted elsewhere, ADR-017 sync rule) is shown as a main category.
 */
export function categoryTree(categories: readonly Category[], kind?: CategoryKind): CategoryNode[] {
  const pool = categories.filter(
    (c) => c.deletedAt === null && (kind === undefined || c.kind === kind),
  );
  const ids = new Set(pool.map((c) => c.id));
  const isMain = (c: Category) => c.parentId === null || !ids.has(c.parentId);
  return pool
    .filter(isMain)
    .sort(byOrder)
    .map((category) => ({
      category,
      children: pool.filter((c) => !isMain(c) && c.parentId === category.id).sort(byOrder),
    }));
}

/** The main category of a category: itself when it is a main category or its parent is gone. */
export function mainCategoryOf(id: Uuid, categories: ReadonlyMap<Uuid, Category>): Uuid {
  const parentId = categories.get(id)?.parentId ?? null;
  return parentId !== null && categories.has(parentId) ? parentId : id;
}

/** Category ids a filter matches: each chosen id plus the subcategories of chosen mains. */
export function expandCategoryIds(ids: readonly Uuid[], categories: readonly Category[]): Uuid[] {
  const chosen = new Set(ids);
  const expanded = new Set(ids);
  for (const c of categories) {
    if (c.parentId !== null && chosen.has(c.parentId)) expanded.add(c.id);
  }
  return [...expanded];
}

/** True when a category, or its main category, is archived (ADR-017: not for new use). */
export function isCategoryArchived(id: Uuid, categories: ReadonlyMap<Uuid, Category>): boolean {
  const category = categories.get(id);
  if (!category || category.deletedAt !== null) return true;
  if (category.archivedAt !== null) return true;
  const parent = category.parentId === null ? undefined : categories.get(category.parentId);
  return parent !== undefined && parent.archivedAt !== null;
}

export interface SubcategoryTotal {
  categoryId: Uuid;
  totalMinor: number;
}

export interface MainCategoryTotal {
  categoryId: Uuid;
  currency: CurrencyCode;
  /** Transactions assigned to the main category itself. */
  directMinor: number;
  /** Direct plus every subcategory, each transaction counted once. */
  totalMinor: number;
  subcategories: SubcategoryTotal[];
}

/**
 * ADR-017 roll-up of income or expense: per currency and main category, its direct amount,
 * each subcategory's amount, and the total. Transactions without a category are skipped;
 * only entries that count in reports (ADR-002 rule) are added. Sorted by total, largest
 * first, then by category id.
 */
export function rollUpByCategory(
  transactions: readonly Transaction[],
  categories: readonly Category[],
  kind: CategoryKind,
  options: ReportingOptions = DEFAULT_REPORTING,
  /** Expense roll-ups are net of these (ADR-025), so a total may be negative. */
  refunds: readonly RefundLine[] = [],
  /** ADR-049: income roll-ups are net of these income returns, so a total may be negative. */
  incomeReturns: readonly RefundLine[] = [],
): MainCategoryTotal[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map<string, MainCategoryTotal & { subs: Map<Uuid, number> }>();
  const add = (categoryId: Uuid, currency: CurrencyCode, amountMinor: number) => {
    const mainId = mainCategoryOf(categoryId, byId);
    const key = `${currency}|${mainId}`;
    const total = totals.get(key) ?? {
      categoryId: mainId,
      currency,
      directMinor: 0,
      totalMinor: 0,
      subcategories: [],
      subs: new Map<Uuid, number>(),
    };
    total.totalMinor = checkedAdd(total.totalMinor, amountMinor);
    if (mainId === categoryId) total.directMinor = checkedAdd(total.directMinor, amountMinor);
    else total.subs.set(categoryId, checkedAdd(total.subs.get(categoryId) ?? 0, amountMinor));
    totals.set(key, total);
  };
  for (const t of transactions) {
    if (t.kind !== kind || !countsInReports(t, options)) continue;
    for (const line of categoryLines(t)) add(line.categoryId, t.currency, line.amountMinor);
  }
  if (kind === 'expense') {
    for (const r of refunds) add(r.categoryId, r.currency, checkedSubtract(0, r.amountMinor));
  } else {
    for (const r of incomeReturns) add(r.categoryId, r.currency, checkedSubtract(0, r.amountMinor));
  }
  const bySize = (a: { totalMinor: number; categoryId: Uuid }, b: typeof a) =>
    b.totalMinor - a.totalMinor || (a.categoryId < b.categoryId ? -1 : 1);
  return [...totals.values()]
    .map(({ subs, ...total }) => ({
      ...total,
      subcategories: [...subs.entries()]
        .map(([categoryId, totalMinor]) => ({ categoryId, totalMinor }))
        .sort(bySize),
    }))
    .sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : bySize(a, b)));
}
