// Budget rules (EP-013, ADR-006, ADR-017): spent, utilization and status per calendar month,
// and totals that never count a nested budget twice.
import type { Budget, Category, CurrencyCode, Transaction, Uuid } from '@expense-planner/contracts';
import { categoryLines, type CategoryLine } from './allocations.ts';
import { expandCategoryIds, mainCategoryOf } from './categories.ts';
import type { Period } from './dashboard.ts';
import { DEFAULT_REPORTING, countsInReports, type ReportingOptions } from './history.ts';
import type { RefundLine } from './refunds.ts';
import { checkedAdd, checkedSubtract } from './money.ts';

export type BudgetStatus = 'onTrack' | 'approaching' | 'exceeded';

export interface BudgetThresholds {
  /** "Approaching" from here, in basis points; a setting from EP-024 (50% to 95%). */
  warnBp: number;
  /** "Exceeded" from here; stays at 100% (EP-024, D4). */
  limitBp: number;
}

/** ADR-006 default warnings: 80% and 100%. */
export const BUDGET_THRESHOLDS: BudgetThresholds = Object.freeze({ warnBp: 8000, limitBp: 10000 });

export interface BudgetUsage {
  budget: Budget;
  /** Net of refunds (ADR-025); may be negative. */
  spentMinor: number;
  /** spent + refunds. */
  grossMinor: number;
  /** Refunds dated in the month under the budget's categories and currency. */
  refundsMinor: number;
  /** limit − spent; negative when exceeded. */
  remainingMinor: number;
  /** Utilization in basis points, rounded down (8500 = 85%). */
  utilizationBp: number;
  status: BudgetStatus;
  /** True when every category sits inside another budget's main categories (ADR-017). */
  nested: boolean;
}

export interface BudgetTotals {
  currency: CurrencyCode;
  /** Limits of budgets that are not nested. */
  budgetedMinor: number;
  /** Spent across the union of the budgets' categories, each transaction once. */
  spentMinor: number;
  /** budgeted − spent; negative when the month's spending is above what is budgeted (S08). */
  leftMinor: number;
}

export interface BudgetOverview {
  usages: BudgetUsage[];
  totals: BudgetTotals[];
}

export function budgetStatus(
  utilizationBp: number,
  thresholds: BudgetThresholds = BUDGET_THRESHOLDS,
): BudgetStatus {
  if (utilizationBp >= thresholds.limitBp) return 'exceeded';
  if (utilizationBp >= thresholds.warnBp) return 'approaching';
  return 'onTrack';
}

/** Spent ÷ limit in basis points, rounded down, exact (BigInt). */
export function utilizationOf(spentMinor: number, limitMinor: number): number {
  if (spentMinor <= 0) return 0;
  return Number((BigInt(spentMinor) * 10000n) / BigInt(limitMinor));
}

/** Category ids a budget covers: its categories and their subcategories. */
export function budgetScope(budget: Budget, categories: readonly Category[]): Set<Uuid> {
  return new Set(expandCategoryIds(budget.categoryIds, categories));
}

/**
 * The category lines of expenses of one currency and period that fall in `scope` (ADR-002 rule).
 * A split expense gives only its lines in scope (ADR-022), each once.
 */
function* spendingIn(
  scope: ReadonlySet<Uuid>,
  currency: CurrencyCode,
  period: Period,
  transactions: readonly Transaction[],
  options: ReportingOptions,
): Generator<CategoryLine> {
  for (const t of transactions) {
    if (
      t.kind === 'expense' &&
      t.currency === currency &&
      t.occurredLocalDate >= period.from &&
      t.occurredLocalDate <= period.to &&
      countsInReports(t, options)
    ) {
      for (const line of categoryLines(t)) if (scope.has(line.categoryId)) yield line;
    }
  }
}

/** ADR-025: refunds lower spending in the month they are dated, not the original's month. */
function refundsIn(
  scope: ReadonlySet<Uuid>,
  currency: CurrencyCode,
  period: Period,
  refunds: readonly RefundLine[],
): RefundLine[] {
  return refunds.filter(
    (r) =>
      r.currency === currency &&
      scope.has(r.categoryId) &&
      r.occurredLocalDate >= period.from &&
      r.occurredLocalDate <= period.to,
  );
}

function spentIn(
  scope: ReadonlySet<Uuid>,
  currency: CurrencyCode,
  period: Period,
  transactions: readonly Transaction[],
  options: ReportingOptions,
  refunds: readonly RefundLine[],
): number {
  let spent = 0;
  for (const line of spendingIn(scope, currency, period, transactions, options)) {
    spent = checkedAdd(spent, line.amountMinor);
  }
  for (const r of refundsIn(scope, currency, period, refunds)) {
    spent = checkedSubtract(spent, r.amountMinor);
  }
  return spent;
}

export interface BudgetSpendingLine {
  categoryId: Uuid;
  /** True when the amount sits on a main category itself, not on a subcategory. */
  direct: boolean;
  spentMinor: number;
}

/**
 * EP-082: a budget's spending per category, largest first. Uses the same transactions as its
 * spent figure, so the lines always add up to it, each transaction counted once.
 */
export function budgetBreakdown(
  budget: Budget,
  transactions: readonly Transaction[],
  categories: readonly Category[],
  period: Period,
  options: ReportingOptions = DEFAULT_REPORTING,
  refunds: readonly RefundLine[] = [],
): BudgetSpendingLine[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const scope = budgetScope(budget, categories);
  const lines = new Map<Uuid, number>();
  for (const line of spendingIn(scope, budget.currency, period, transactions, options)) {
    lines.set(line.categoryId, checkedAdd(lines.get(line.categoryId) ?? 0, line.amountMinor));
  }
  for (const r of refundsIn(scope, budget.currency, period, refunds)) {
    lines.set(r.categoryId, checkedSubtract(lines.get(r.categoryId) ?? 0, r.amountMinor));
  }
  return [...lines.entries()]
    .map(([categoryId, spentMinor]) => ({
      categoryId,
      direct: mainCategoryOf(categoryId, byId) === categoryId,
      spentMinor,
    }))
    .sort((a, b) => b.spentMinor - a.spentMinor || (a.categoryId < b.categoryId ? -1 : 1));
}

/**
 * A budget is nested when it has the same currency as another active budget and every one
 * of its categories is a subcategory whose main category that other budget lists (ADR-017:
 * a subcategory budget under a budgeted main category is a limit inside it).
 */
function isNested(budget: Budget, others: readonly Budget[], byId: ReadonlyMap<Uuid, Category>) {
  return others.some(
    (other) =>
      other.id !== budget.id &&
      other.currency === budget.currency &&
      budget.categoryIds.every((id) => {
        const main = mainCategoryOf(id, byId);
        return main !== id && other.categoryIds.includes(main);
      }),
  );
}

/** Other active budgets whose covered categories meet `budget`'s (S09 warning, ADR-006). */
export function budgetOverlaps(
  budget: Pick<Budget, 'id' | 'categoryIds' | 'currency'>,
  budgets: readonly Budget[],
  categories: readonly Category[],
): Budget[] {
  const scope = new Set(expandCategoryIds(budget.categoryIds, categories));
  return budgets.filter(
    (b) =>
      b.id !== budget.id &&
      b.archivedAt === null &&
      b.deletedAt === null &&
      expandCategoryIds(b.categoryIds, categories).some((id) => scope.has(id)),
  );
}

/** S08 for one calendar month: each active budget's usage and per-currency totals. */
export function budgetOverview(
  budgets: readonly Budget[],
  transactions: readonly Transaction[],
  categories: readonly Category[],
  month: Period,
  options: ReportingOptions = DEFAULT_REPORTING,
  refunds: readonly RefundLine[] = [],
  thresholds: BudgetThresholds = BUDGET_THRESHOLDS,
): BudgetOverview {
  const active = budgets.filter((b) => b.archivedAt === null && b.deletedAt === null);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const usages = active.map((budget): BudgetUsage => {
    const scope = budgetScope(budget, categories);
    const spentMinor = spentIn(scope, budget.currency, month, transactions, options, refunds);
    const refundsMinor = refundsIn(scope, budget.currency, month, refunds).reduce(
      (sum, r) => checkedAdd(sum, r.amountMinor),
      0,
    );
    const utilizationBp = utilizationOf(spentMinor, budget.limitMinor);
    return {
      budget,
      spentMinor,
      grossMinor: checkedAdd(spentMinor, refundsMinor),
      refundsMinor,
      remainingMinor: checkedSubtract(budget.limitMinor, spentMinor),
      utilizationBp,
      status: budgetStatus(utilizationBp, thresholds),
      nested: isNested(budget, active, byId),
    };
  });
  const currencies = [...new Set(active.map((b) => b.currency))].sort();
  const totals = currencies.map((currency): BudgetTotals => {
    const mine = usages.filter((u) => u.budget.currency === currency);
    const union = new Set(mine.flatMap((u) => [...budgetScope(u.budget, categories)]));
    const budgetedMinor = mine
      .filter((u) => !u.nested)
      .reduce((sum, u) => checkedAdd(sum, u.budget.limitMinor), 0);
    const spentMinor = spentIn(union, currency, month, transactions, options, refunds);
    return {
      currency,
      budgetedMinor,
      spentMinor,
      leftMinor: checkedSubtract(budgetedMinor, spentMinor),
    };
  });
  return { usages, totals };
}
