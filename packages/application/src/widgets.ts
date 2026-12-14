// EP-050: dashboard and widget registries (ADR-024, dashboard-architecture.md §3, §5 and §7).
// A widget declares what it reads and computes its own view data; `null` means it has no
// data and is not shown. Each platform renders a widget id with its own component.
import type { CurrencyCode, LocalDate } from '@expense-planner/contracts';
import {
  budgetOverview,
  budgetStatus,
  utilizationOf,
  type BudgetStatus,
  operatingSavings,
  walletHoldings,
  type DashboardSummary,
  type FlowBucket,
  type MainCategoryTotal,
  type OperatingSavings,
  type Period,
  type PriorityTotal,
  type WalletHoldings,
} from '@expense-planner/domain';
import type { AnalyticsData, DataNeed } from './analytics.ts';
import { HOME_COMMITMENTS, type CommitmentRow } from './commitments.ts';
import type { ChangedEntity } from './events.ts';
import type { GoalSummary } from './goals.ts';

export type DashboardId = 'main';

/** Widget ids are stable: they are what preferences will store (EP-053). */
export const WIDGET_IDS = [
  'tiles',
  'priorities',
  'categories',
  'trend',
  'balances',
  'savings',
  'budgetsMonth',
  'debts',
  'goals',
  'commitments',
] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];

/** Filter facets a widget honours (FilterSpec, EP-052). */
export type FilterFacet = 'period' | 'currency' | 'wallets' | 'types' | 'categories';

/** What every widget computes from: one shared load (EP-049). */
export interface WidgetInput {
  currency: CurrencyCode;
  summary: DashboardSummary;
  /** The S02 period's data. */
  data: AnalyticsData;
  /** The current month's data, for the budget widget; the same load when the period is it. */
  month: AnalyticsData;
}

export interface BudgetsMonthView {
  currency: CurrencyCode;
  month: Period;
  spentMinor: number;
  budgetedMinor: number;
  /** Spent ÷ budgeted in basis points, rounded down; display stops at 0% (ADR-025). */
  utilizationBp: number;
  status: BudgetStatus;
  approaching: number;
  exceeded: number;
}

export interface SavingsView extends OperatingSavings {
  currency: CurrencyCode;
  /** Net of income returns (ADR-049); may be below zero, with no rate then (P6). */
  incomeMinor: number;
  expenseMinor: number;
  /** Closing minus opening for the period (ADR-024). */
  netCashFlowMinor: number;
}

/** EP-016 (D9): what is owed in the S02 currency, open debts only. */
export interface DebtsWidgetView {
  currency: CurrencyCode;
  owedToMeMinor: number;
  iOweMinor: number;
}

/** EP-095 (D9): active goals in the S02 currency, at most three, with how many there are. */
export interface GoalsWidgetView {
  currency: CurrencyCode;
  goals: GoalSummary[];
  count: number;
}

/** EP-056 (D2): the Home currency's commitments, at most five, with how many there are. */
export interface CommitmentsWidgetView {
  currency: CurrencyCode;
  today: LocalDate;
  rows: CommitmentRow[];
  count: number;
}

/** At most this many goals on the Home card; "All goals" opens S28. */
export const HOME_GOALS = 3;

/** View data per widget id. */
export interface WidgetData {
  tiles: DashboardSummary;
  priorities: PriorityTotal[];
  categories: MainCategoryTotal[];
  trend: FlowBucket[];
  balances: WalletHoldings;
  savings: SavingsView;
  budgetsMonth: BudgetsMonthView;
  debts: DebtsWidgetView;
  goals: GoalsWidgetView;
  commitments: CommitmentsWidgetView;
}

export interface WidgetDefinition<Id extends WidgetId = WidgetId> {
  id: Id;
  /** A message key of the ui catalog; application may not import ui (ADR-014). */
  titleKey: string | null;
  dashboards: readonly DashboardId[];
  needs: readonly DataNeed[];
  filters: readonly FilterFacet[];
  defaultOrder: number;
  sizes: readonly ('compact' | 'wide')[];
  /** Null means no underlying data, so the widget is not shown. */
  compute(input: WidgetInput): WidgetData[Id] | null;
}

export type DashboardWidget = { [Id in WidgetId]: { id: Id; data: WidgetData[Id] } }[WidgetId];

/** S02 shows no breakdown while the period has no income, expense, refund or return (EP-012). */
function hasFlows(s: DashboardSummary): boolean {
  return (
    s.grossIncomeMinor !== 0 ||
    s.incomeReturnsMinor !== 0 ||
    s.grossExpenseMinor !== 0 ||
    s.refundsMinor !== 0
  );
}

const SUMMARY_NEEDS: readonly DataNeed[] = [
  'wallets',
  'dayTotals',
  'transactions',
  'refunds',
  'categories',
];

/** The registry. A module adds its widgets here when it ships; nothing else can appear. */
export const WIDGETS: { readonly [Id in WidgetId]: WidgetDefinition<Id> } = {
  tiles: {
    id: 'tiles',
    titleKey: null,
    dashboards: ['main'],
    needs: SUMMARY_NEEDS,
    filters: ['period', 'currency'],
    defaultOrder: 10,
    sizes: ['wide'],
    compute: ({ summary }) => summary,
  },
  priorities: {
    id: 'priorities',
    titleKey: 'home.priorities',
    dashboards: ['main'],
    needs: ['transactions', 'refunds'],
    filters: ['period', 'currency'],
    defaultOrder: 20,
    sizes: ['compact', 'wide'],
    compute: ({ summary }) =>
      hasFlows(summary) && summary.priorities.length > 0 ? summary.priorities : null,
  },
  categories: {
    id: 'categories',
    titleKey: 'home.categories',
    dashboards: ['main'],
    needs: ['transactions', 'refunds', 'categories'],
    filters: ['period', 'currency', 'categories'],
    defaultOrder: 30,
    sizes: ['compact', 'wide'],
    compute: ({ summary }) =>
      hasFlows(summary) && summary.expenseCategories.length > 0 ? summary.expenseCategories : null,
  },
  trend: {
    id: 'trend',
    titleKey: 'home.trend',
    dashboards: ['main'],
    needs: ['transactions', 'refunds'],
    filters: ['period', 'currency'],
    defaultOrder: 40,
    sizes: ['wide'],
    compute: ({ summary }) =>
      hasFlows(summary)
        ? summary.buckets.filter((b) => b.incomeMinor !== 0 || b.expenseMinor !== 0)
        : null,
  },
  balances: {
    id: 'balances',
    titleKey: 'dash.balances',
    dashboards: ['main'],
    needs: ['wallets', 'dayTotals'],
    filters: ['currency'],
    defaultOrder: 50,
    sizes: ['compact', 'wide'],
    compute: ({ currency, data }) =>
      data.wallets.some((w) => w.currency === currency)
        ? walletHoldings(data.wallets, data.dayTotals, currency)
        : null,
  },
  savings: {
    id: 'savings',
    titleKey: 'dash.savings',
    dashboards: ['main'],
    needs: ['wallets', 'dayTotals', 'transactions', 'refunds'],
    filters: ['period', 'currency'],
    defaultOrder: 60,
    sizes: ['compact', 'wide'],
    compute: ({ currency, summary }) => {
      const netCashFlowMinor = summary.closingMinor - summary.openingMinor;
      if (!hasFlows(summary) && netCashFlowMinor === 0) return null;
      return {
        currency,
        incomeMinor: summary.incomeMinor,
        expenseMinor: summary.expenseMinor,
        ...operatingSavings(summary.incomeMinor, summary.expenseMinor),
        netCashFlowMinor,
      };
    },
  },
  budgetsMonth: {
    id: 'budgetsMonth',
    titleKey: 'dash.budgetsMonth',
    dashboards: ['main'],
    needs: ['budgets', 'transactions', 'refunds', 'categories'],
    filters: ['currency'],
    defaultOrder: 70,
    sizes: ['compact', 'wide'],
    compute: ({ currency, month }) => {
      const active = month.budgets.filter(
        (b) => b.archivedAt === null && b.deletedAt === null && b.currency === currency,
      );
      if (active.length === 0 || month.period === null) return null;
      const overview = budgetOverview(
        active,
        month.transactions,
        month.categories,
        month.period,
        month.settings.reporting,
        month.refunds,
        month.settings.thresholds,
      );
      const totals = overview.totals.find((t) => t.currency === currency);
      const spentMinor = totals?.spentMinor ?? 0;
      const budgetedMinor = totals?.budgetedMinor ?? 0;
      const utilizationBp = budgetedMinor > 0 ? utilizationOf(spentMinor, budgetedMinor) : 0;
      return {
        currency,
        month: month.period,
        spentMinor,
        budgetedMinor,
        utilizationBp,
        status: budgetStatus(utilizationBp, month.settings.thresholds),
        approaching: overview.usages.filter((u) => u.status === 'approaching').length,
        exceeded: overview.usages.filter((u) => u.status === 'exceeded').length,
      };
    },
  },
  debts: {
    id: 'debts',
    titleKey: 'dash.debts',
    dashboards: ['main'],
    needs: ['debts'],
    filters: ['currency'],
    defaultOrder: 80,
    sizes: ['compact', 'wide'],
    compute: ({ currency, data }) => {
      const own = data.debtTotals.filter((t) => t.currency === currency);
      if (own.length === 0) return null;
      const of = (direction: 'receivable' | 'payable') =>
        own.find((t) => t.direction === direction)?.outstandingMinor ?? 0;
      return { currency, owedToMeMinor: of('receivable'), iOweMinor: of('payable') };
    },
  },
  goals: {
    id: 'goals',
    titleKey: 'goal.home',
    dashboards: ['main'],
    needs: ['goals'],
    filters: ['currency'],
    defaultOrder: 90,
    sizes: ['compact', 'wide'],
    compute: ({ currency, data }) => {
      const own = data.goals.filter((g) => g.goal.currency === currency);
      if (own.length === 0) return null;
      return { currency, goals: own.slice(0, HOME_GOALS), count: own.length };
    },
  },
  commitments: {
    id: 'commitments',
    titleKey: 'home.commitments',
    dashboards: ['main'],
    needs: ['commitments'],
    filters: ['currency'],
    defaultOrder: 100,
    sizes: ['compact', 'wide'],
    // Shown only when something is coming up (EP-056); expected amounts, never actual (EP-032).
    compute: ({ currency, data }) => {
      if (data.commitments === null) return null;
      const own = data.commitments.rows.filter((r) => r.currency === currency);
      if (own.length === 0) return null;
      return {
        currency,
        today: data.commitments.today,
        rows: own.slice(0, HOME_COMMITMENTS),
        count: own.length,
      };
    },
  },
};

/** Where each widget's figure drills down to (dashboard-architecture.md §7). */
export const WIDGET_SCREENS: Readonly<Partial<Record<WidgetId, `S${number}`>>> = {
  balances: 'S06',
  savings: 'S03',
  budgetsMonth: 'S08',
  debts: 'S15',
  goals: 'S28',
  commitments: 'S20',
};

/** A stored widget preference (EP-053); ids this app does not know are kept, not shown. */
export interface WidgetPreference {
  id: string;
  visible: boolean;
  order: number;
}

/**
 * The widgets of a dashboard in display order: the stored order where there is one, then the
 * registry's default order. An unknown stored id is ignored here and kept by its owner
 * (ADR-018); a hidden widget is left out.
 */
export function dashboardWidgets(
  dashboardId: DashboardId,
  preferences: readonly WidgetPreference[] = [],
): WidgetDefinition[] {
  const stored = new Map(preferences.map((p) => [p.id, p]));
  return (Object.values(WIDGETS) as WidgetDefinition[])
    .filter((w) => w.dashboards.includes(dashboardId) && stored.get(w.id)?.visible !== false)
    .sort(
      (a, b) =>
        (stored.get(a.id)?.order ?? a.defaultOrder) - (stored.get(b.id)?.order ?? b.defaultOrder),
    );
}

/** What the dashboard's widgets read, as one set: the loader reads each once. */
export function needsOf(widgets: readonly WidgetDefinition[]): Set<DataNeed> {
  return new Set(widgets.flatMap((w) => w.needs));
}

const NEED_ENTITIES: Readonly<Record<DataNeed, readonly ChangedEntity[]>> = {
  wallets: ['wallets'],
  dayTotals: ['ledger'],
  transactions: ['transactions', 'ledger'],
  refunds: ['transactions', 'ledger'],
  budgets: ['budgets'],
  categories: ['categories'],
  debts: ['debts', 'people'],
  goals: ['goals', 'wallets', 'ledger'],
  commitments: ['recurring', 'debts', 'people', 'wallets', 'categories', 'ledger'],
};

/**
 * Whether a change event affects a dashboard (ADR-015, §9 step 5): only changes to what its
 * widgets read refresh it, and settings (the checklist). A template or rule change does not.
 */
export function dashboardRefreshesOn(
  dashboardId: DashboardId,
  entities: readonly ChangedEntity[],
): boolean {
  const relevant = new Set<ChangedEntity>(['settings']);
  for (const need of needsOf(dashboardWidgets(dashboardId))) {
    for (const entity of NEED_ENTITIES[need]) relevant.add(entity);
  }
  return entities.some((e) => relevant.has(e));
}

/** Computes each widget on the shared input, dropping those with no data. */
export function computeWidgets(
  widgets: readonly WidgetDefinition[],
  input: WidgetInput,
): DashboardWidget[] {
  const out: DashboardWidget[] = [];
  for (const w of widgets) {
    const data = w.compute(input);
    if (data !== null) out.push({ id: w.id, data } as DashboardWidget);
  }
  return out;
}
