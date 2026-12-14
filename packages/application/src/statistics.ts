// S10 statistics and trends (EP-014).
import type { CurrencyCode, LocalDate, Uuid } from '@expense-planner/contracts';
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
import { loadAnalyticsData } from './analytics.ts';
import { linkedTransactions, type FilterOption } from './history.ts';
import { refundsInPeriod } from './refunds.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { categoryOptionOf, categoryOptionsInTreeOrder } from './transactions.ts';

export type StatisticsRange =
  { kind: 'thisMonth' | 'last3Months' | 'thisYear' } | { kind: 'custom'; period: Period };

export interface StatisticsQuery {
  range: StatisticsRange;
  currency: CurrencyCode | null;
  walletIds: Uuid[];
  /** Main categories include their subcategories (ADR-017). */
  categoryIds: Uuid[];
  /** EP-039: incomes and expenses with any of these tags, and the refunds that follow them. */
  tagIds?: Uuid[];
  /** EP-039: incomes and expenses of any of these events, and the refunds that follow them. */
  eventIds?: Uuid[];
  unit: TrendUnit;
}

export interface StatisticsView {
  stats: Statistics | null;
  currencies: CurrencyCode[];
  wallets: FilterOption[];
  categories: FilterOption[];
  /** EP-039: tags by name, and events (archived included), for the S10 filter. */
  tags: FilterOption[];
  events: FilterOption[];
  /** Names of categories in the rankings. */
  categoryNames: Record<Uuid, string>;
  /** Records in the period this app cannot fully read; above zero, S10 says so (EP-049). */
  unreadable: number;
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

/** S10: one currency's statistics for the range and filters, and the filter choices. */
export async function statisticsView(
  deps: AppDeps,
  open: OpenProfile,
  query: StatisticsQuery,
): Promise<StatisticsView> {
  const { profile } = open;
  const {
    wallets,
    categories: allCategories,
    dayTotals,
  } = await loadAnalyticsData(open, ['wallets', 'categories', 'dayTotals']);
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
    tags: (await open.session.tags.list()).map((t) => ({ id: t.id, name: t.name })),
    events: (await open.session.events.list()).map((e) => ({ id: e.id, name: e.name })),
  };
  const currency =
    query.currency !== null && currencies.includes(query.currency) ? query.currency : currencies[0];
  if (currency === undefined) return { ...base, stats: null, categoryNames: {}, unreadable: 0 };

  // The first day with data: the earliest ledger entry of any wallet that is not deleted.
  const walletIds = new Set(wallets.map((w) => w.id));
  let firstDate: LocalDate | null = null;
  for (const t of dayTotals) {
    if (walletIds.has(t.walletId) && (firstDate === null || t.localDate < firstDate)) {
      firstDate = t.localDate;
    }
  }
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const period = rangePeriod(query.range, today);
  const data = await loadAnalyticsData(open, ['transactions', 'refunds'], period);
  // EP-039 (ADR-045): a tag or event facet narrows the records first; a refund follows its
  // original's links, so the net figures stay consistent. Each transaction counts once.
  let { transactions, refunds, incomeReturns } = data;
  const facets = [
    [query.tagIds ?? [], 'tagged'],
    [query.eventIds ?? [], 'forEvent'],
  ] as const;
  if (facets.some(([ids]) => ids.length > 0)) {
    const originalOf = new Map(
      (await refundsInPeriod(open.session, period)).map((r) => [r.id, r.originalTransactionId]),
    );
    for (const [ids, linkType] of facets) {
      if (ids.length === 0) continue;
      const linked = await linkedTransactions(open.session, ids, linkType);
      transactions = transactions.filter((t) => linked.has(t.id));
      // ADR-050 (P5): a return of an income follows its income's tags and event, as a refund
      // follows its original's. A charge return (ADR-049) has no income record of its own to
      // carry them, so a tag or event filter leaves it out.
      incomeReturns = incomeReturns.filter((l) => {
        const original = originalOf.get(l.refundId);
        return original !== undefined && original !== null && linked.has(original);
      });
      refunds = refunds.filter((r) => {
        const original = originalOf.get(r.refundId);
        return original !== undefined && original !== null && linked.has(original);
      });
    }
  }
  const stats = statistics({
    currency,
    period,
    transactions,
    categories: allCategories,
    walletIds: query.walletIds,
    categoryIds:
      query.categoryIds.length === 0 ? [] : expandCategoryIds(query.categoryIds, allCategories),
    firstDate,
    today,
    unit: query.unit,
    refunds,
    incomeReturns,
    options: data.settings.reporting,
  });
  const categoryNames: Record<Uuid, string> = {};
  for (const total of [...stats.income, ...stats.expense]) {
    for (const id of [total.categoryId, ...total.subcategories.map((s) => s.categoryId)]) {
      const c = byId.get(id);
      if (c) categoryNames[id] = categoryOptionOf(c, byId, profile.locale).name;
    }
  }
  return { ...base, stats, categoryNames, unreadable: data.unreadable };
}
