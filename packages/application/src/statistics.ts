// S10 statistics and trends (EP-014).
import type { CurrencyCode, LocalDate, Transaction, Uuid } from '@expense-planner/contracts';
import {
  expandCategoryIds,
  localDateOf,
  periodOf,
  statistics,
  type Period,
  type Statistics,
  type TrendUnit,
} from '@expense-planner/domain';
import { shiftMonth } from './budgets.ts';
import type { FilterOption } from './history.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { loadRefundLines } from './refunds.ts';
import { categoryOptionOf, categoryOptionsInTreeOrder } from './transactions.ts';

export type StatisticsRange =
  { kind: 'thisMonth' | 'last3Months' | 'thisYear' } | { kind: 'custom'; period: Period };

export interface StatisticsQuery {
  range: StatisticsRange;
  currency: CurrencyCode | null;
  walletIds: Uuid[];
  /** Main categories include their subcategories (ADR-017). */
  categoryIds: Uuid[];
  unit: TrendUnit;
}

export interface StatisticsView {
  stats: Statistics | null;
  currencies: CurrencyCode[];
  wallets: FilterOption[];
  categories: FilterOption[];
  /** Names of categories in the rankings. */
  categoryNames: Record<Uuid, string>;
}

/** The dates of a preset range around `today` (local dates, ADR-005). */
export function rangePeriod(range: StatisticsRange, today: LocalDate): Period {
  if (range.kind === 'custom') return range.period;
  const month = periodOf('month', today);
  if (range.kind === 'thisMonth') return month;
  if (range.kind === 'last3Months') {
    return { from: `${shiftMonth(today.slice(0, 7), -2)}-01`, to: month.to };
  }
  return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
}

async function allTransactions({ session }: OpenProfile): Promise<Transaction[]> {
  const all: Transaction[] = [];
  let after: string | null = null;
  do {
    const page = await session.transactions.listByOccurred({ after, limit: 500 });
    all.push(...page.items);
    after = page.next;
  } while (after !== null);
  return all;
}

/** S10: one currency's statistics for the range and filters, and the filter choices. */
export async function statisticsView(
  deps: AppDeps,
  open: OpenProfile,
  query: StatisticsQuery,
): Promise<StatisticsView> {
  const { session, profile } = open;
  const wallets = (await session.wallets.list({ includeArchived: true })).filter(
    (w) => w.deletedAt === null,
  );
  const allCategories = await session.categories.list({ includeArchived: true });
  const byId = new Map(allCategories.map((c) => [c.id, c]));
  const currencies = [...new Set(wallets.map((w) => w.currency))].sort((a, b) =>
    a === profile.baseCurrency ? -1 : b === profile.baseCurrency ? 1 : a < b ? -1 : 1,
  );
  const options = (['expense', 'income'] as const).flatMap((kind) =>
    categoryOptionsInTreeOrder(allCategories, kind, profile.locale).map((o) => ({
      id: o.category.id,
      name: o.fullName,
    })),
  );
  const base = {
    currencies,
    wallets: wallets.map((w) => ({ id: w.id, name: `${w.name} (${w.currency})` })),
    categories: options,
  };
  const currency =
    query.currency !== null && currencies.includes(query.currency) ? query.currency : currencies[0];
  if (currency === undefined) return { ...base, stats: null, categoryNames: {} };

  // The first day with data: the earliest ledger entry of any wallet that is not deleted.
  let firstDate: LocalDate | null = null;
  for (const w of wallets) {
    for (const e of await session.wallets.entries(w.id)) {
      if (firstDate === null || e.occurredLocalDate < firstDate) firstDate = e.occurredLocalDate;
    }
  }
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const stats = statistics({
    currency,
    period: rangePeriod(query.range, today),
    transactions: await allTransactions(open),
    categories: allCategories,
    walletIds: query.walletIds,
    categoryIds:
      query.categoryIds.length === 0 ? [] : expandCategoryIds(query.categoryIds, allCategories),
    firstDate,
    today,
    unit: query.unit,
    refunds: await loadRefundLines(open),
  });
  const categoryNames: Record<Uuid, string> = {};
  for (const total of [...stats.income, ...stats.expense]) {
    for (const id of [total.categoryId, ...total.subcategories.map((s) => s.categoryId)]) {
      const c = byId.get(id);
      if (c) categoryNames[id] = categoryOptionOf(c, byId, profile.locale).name;
    }
  }
  return { ...base, stats, categoryNames };
}
