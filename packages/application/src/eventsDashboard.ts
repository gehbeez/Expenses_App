// EP-061 (S25; Release 2 plan, D6): the Events & Trips dashboard. Read only. It compares events in
// one currency: each event's figures are S29's own (eventSummary), and the totals add them up. An
// expense belongs to at most one event (ADR-045, D5), so no expense counts twice. Spending by
// person comes from EP-040's shares (F-10.04): rows, Not attributed and Unallocated add up to the
// net. The category breakdown (F-10.05) is net of refunds, as on S29. Nothing here posts, and
// event figures never join overall spending, S08 or "total budgeted".
import type {
  CurrencyCode,
  Event,
  HistoryFilter,
  LocalDate,
  Refund,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { EMPTY_HISTORY_FILTER } from '@expense-planner/contracts';
import { checkedAdd, checkedSubtract, localDateOf, type Period } from '@expense-planner/domain';
import type { DashboardFilterRules, DashboardRange } from './dashboardFilters.ts';
import {
  eventByPerson,
  eventRecords,
  eventSummaryOf,
  eventTiming,
  type EventByPerson,
  type EventTiming,
} from './eventsModule.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

export type EventsDashboardRangeKind = 'allTime' | 'thisYear' | 'lastYear';

/** S25's filters: the events whose dates fall in a period, and one currency. */
export const EVENTS_DASHBOARD_RULES: DashboardFilterRules<EventsDashboardRangeKind> = {
  ranges: ['allTime', 'thisYear', 'lastYear'],
  defaultRange: 'allTime',
};

/** The period a range stands for, or null for all time (every event). */
export function eventsDashboardPeriod(
  range: DashboardRange<EventsDashboardRangeKind>,
  today: LocalDate,
): Period | null {
  if (range.kind === 'custom' && 'period' in range) return range.period;
  const year = Number(today.slice(0, 4));
  if (range.kind === 'thisYear') return { from: `${year}-01-01`, to: `${year}-12-31` };
  if (range.kind === 'lastYear') return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  return null;
}

/** Whether an event's dates meet a period; one with no end runs to today. */
function overlaps(event: Event, period: Period, today: LocalDate): boolean {
  const end = event.endDate ?? (today > event.startDate ? today : event.startDate);
  return event.startDate <= period.to && end >= period.from;
}

/** Spending figures in one currency, net of refunds (ADR-025). */
export interface EventFlow {
  grossMinor: number;
  refundsMinor: number;
  /** Below zero when more came back than was spent. */
  netMinor: number;
}

export interface EventsDashboardRow {
  event: Event;
  timing: EventTiming;
  archived: boolean;
  /** The event's spending in the chosen currency; zero when it has none in it. */
  flow: EventFlow;
  incomeMinor: number;
  /** Its budget, only when the budget is in the chosen currency (ADR-045). */
  budget: { limitMinor: number; leftMinor: number; utilizationBp: number } | null;
  /** Its largest categories, with their share of the event's net in basis points (F-10.05). */
  topCategories: { categoryId: Uuid; netMinor: number; shareBp: number | null }[];
}

export interface EventsDashboard {
  today: LocalDate;
  period: Period | null;
  /** Currencies any listed event has spending, income or a budget in; the base currency first. */
  currencies: CurrencyCode[];
  currency: CurrencyCode;
  /** The events in the period, newest start first (event history, F-10.05). */
  rows: EventsDashboardRow[];
  /** All listed events together, in the chosen currency. */
  total: EventFlow;
  incomeMinor: number;
  /** Net per category across the listed events, largest first; may be below zero. */
  byCategory: { categoryId: Uuid; netMinor: number }[];
  /** Spending by person across the listed events (F-10.04), or null when no expense has shares. */
  byPerson: EventByPerson | null;
  /** The S03 filter that lists every record counted here (the listed events, this currency). */
  drill: HistoryFilter;
}

const TOP = 3;

/** a ÷ b in basis points, rounded down; null when b is not above zero. */
function shareBp(a: number, b: number): number | null {
  if (b <= 0 || a <= 0) return null;
  return Number((BigInt(a) * 10000n) / BigInt(b));
}

/**
 * S25, or null when there is no event at all. `currency` null picks the base currency when an
 * event uses it, else the first one.
 */
export async function eventsDashboard(
  deps: AppDeps,
  open: OpenProfile,
  query: { range: DashboardRange<EventsDashboardRangeKind>; currency: CurrencyCode | null },
): Promise<EventsDashboard | null> {
  const all = await open.session.events.list();
  if (all.length === 0) return null;
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const period = eventsDashboardPeriod(query.range, today);
  const events = all.filter((e) => period === null || overlaps(e, period, today));

  const loaded = await Promise.all(
    events.map(async (event) => ({
      event,
      records: await eventRecords(open, event.id),
      summary: await eventSummaryOf(open, event),
    })),
  );
  const found = new Set<CurrencyCode>();
  for (const { event, summary } of loaded) {
    for (const c of summary.currencies) found.add(c.currency);
    if (event.budgetCurrency !== null && event.budgetMinor !== null)
      found.add(event.budgetCurrency);
  }
  const base = open.profile.baseCurrency;
  const currencies = [...found].sort((a, b) =>
    a === base ? -1 : b === base ? 1 : a < b ? -1 : a > b ? 1 : 0,
  );
  if (currencies.length === 0) currencies.push(base);
  const currency =
    query.currency !== null && currencies.includes(query.currency)
      ? query.currency
      : (currencies[0] ?? base);

  const total: EventFlow = { grossMinor: 0, refundsMinor: 0, netMinor: 0 };
  let incomeMinor = 0;
  const categories = new Map<Uuid, number>();
  const transactions: Transaction[] = [];
  const refunds: Refund[] = [];
  const rows: EventsDashboardRow[] = loaded.map(({ event, records, summary }) => {
    transactions.push(...records.transactions);
    refunds.push(...records.refunds);
    const figures = summary.currencies.find((c) => c.currency === currency);
    const flow: EventFlow = {
      grossMinor: figures?.grossMinor ?? 0,
      refundsMinor: figures?.refundsMinor ?? 0,
      netMinor: figures?.netMinor ?? 0,
    };
    total.grossMinor = checkedAdd(total.grossMinor, flow.grossMinor);
    total.refundsMinor = checkedAdd(total.refundsMinor, flow.refundsMinor);
    incomeMinor = checkedAdd(incomeMinor, figures?.incomeMinor ?? 0);
    for (const c of figures?.byCategory ?? []) {
      categories.set(c.categoryId, checkedAdd(categories.get(c.categoryId) ?? 0, c.netMinor));
    }
    const budget =
      summary.budget !== null && summary.budget.currency === currency
        ? {
            limitMinor: summary.budget.limitMinor,
            leftMinor: summary.budget.leftMinor,
            utilizationBp: summary.budget.utilizationBp,
          }
        : null;
    return {
      event,
      timing: eventTiming(event, today),
      archived: event.archivedAt !== null,
      flow,
      incomeMinor: figures?.incomeMinor ?? 0,
      budget,
      topCategories: (figures?.byCategory ?? [])
        .filter((c) => c.netMinor > 0)
        .slice(0, TOP)
        .map((c) => ({ ...c, shareBp: shareBp(c.netMinor, flow.netMinor) })),
    };
  });
  total.netMinor = checkedSubtract(total.grossMinor, total.refundsMinor);
  rows.sort(
    (a, b) =>
      b.event.startDate.localeCompare(a.event.startDate) ||
      a.event.name.localeCompare(b.event.name),
  );
  const byPerson = (await eventByPerson(open, [currency], transactions, refunds))[0] ?? null;
  return {
    today,
    period,
    currencies,
    currency,
    rows,
    total,
    incomeMinor,
    byCategory: [...categories]
      .map(([categoryId, netMinor]) => ({ categoryId, netMinor }))
      .sort((a, b) => b.netMinor - a.netMinor || (a.categoryId < b.categoryId ? -1 : 1)),
    byPerson,
    drill: {
      ...EMPTY_HISTORY_FILTER,
      types: ['expense', 'refund'],
      currencies: [currency],
      eventIds: rows.map((r) => r.event.id),
    },
  };
}
