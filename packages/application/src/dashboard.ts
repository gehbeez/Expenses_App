// S02 home dashboard (EP-012) and the "Getting started" checklist (DECISIONS.md 2026-11-03).
import type { CurrencyCode, FormFactor, Transaction, Uuid } from '@expense-planner/contracts';
import {
  dashboardSummary,
  localDateOf,
  periodOf,
  type DashboardSummary,
  type Period,
  type PeriodKind,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { PagePort } from './ports.ts';
import { loadAnalyticsData } from './analytics.ts';
import { reportSettings } from './settings.ts';
import { computeWidgets, dashboardWidgets, needsOf, type DashboardWidget } from './widgets.ts';
import { categoryOptionOf } from './transactions.ts';
import { commitmentsOf } from './commitments.ts';
import { homePreferences, widgetPreferencesOf, type HomePreferences } from './homePreferences.ts';

const CHECKLIST_DISMISSED = 'checklistDismissed';

export interface ChecklistStep {
  /** `export` on web only (DECISIONS.md, 2026-11-03; EP-027). */
  id: 'wallet' | 'expense' | 'budget' | 'export';
  done: boolean;
  optional: boolean;
}

export interface Checklist {
  steps: ChecklistStep[];
  /** Shown until every required step is done or the user dismisses it. */
  visible: boolean;
}

export interface DashboardView {
  /** Currencies of the wallets that are not deleted, base currency first. */
  currencies: CurrencyCode[];
  summary: DashboardSummary | null;
  /** Names of the main categories in `summary.expenseCategories` ("Main"; subcategories too). */
  categoryNames: Record<Uuid, string>;
  checklist: Checklist;
  /** Records in the period this app cannot fully read; above zero, S02 says so (EP-049). */
  unreadable: number;
  /** The visible widgets with data, in display order (EP-050); empty without a summary. */
  widgets: DashboardWidget[];
  /** The period shown: the one asked for, or the preferred default (EP-053). */
  period: DashboardPeriod;
  /** This form factor's Home preferences (EP-053). */
  preferences: HomePreferences;
}

export type DashboardPeriod =
  { kind: Exclude<PeriodKind, 'custom'> } | { kind: 'custom'; period: Period };

/** Whether any transaction is posted and not voided; stops at the first one found. */
async function hasPostedTransaction({ session }: OpenProfile): Promise<boolean> {
  let after: string | null = null;
  do {
    const page: PagePort<Transaction> = await session.transactions.listByOccurred({
      after,
      limit: 50,
    });
    if (page.items.some((t) => t.status === 'posted' && t.deletedAt === null)) return true;
    after = page.next;
  } while (after !== null);
  return false;
}

/**
 * S02: the summary for one currency and period, and the checklist. Every step's completion is
 * derived from data, never stored; only "dismissed" is a setting. A step's data: a wallet
 * that is not deleted; a posted, non-voided transaction; a budget (EP-013, not built yet).
 */
export async function dashboard(
  deps: AppDeps,
  open: OpenProfile,
  asked: DashboardPeriod | null,
  currency: CurrencyCode | null,
  options: { exportStep?: boolean; formFactor?: FormFactor } = {},
): Promise<DashboardView> {
  const { session, profile } = open;
  // EP-053: null period or currency means the preferred one for this form factor.
  const preferences = await homePreferences(open, options.formFactor ?? 'phone');
  const period: DashboardPeriod = asked ?? { kind: preferences.defaultPeriod };
  const wallets = (await loadAnalyticsData(open, ['wallets'])).wallets;
  const currencies = [...new Set(wallets.map((w) => w.currency))].sort((a, b) =>
    a === profile.baseCurrency ? -1 : b === profile.baseCurrency ? 1 : a < b ? -1 : 1,
  );
  const steps: ChecklistStep[] = [
    { id: 'wallet', done: wallets.length > 0, optional: false },
    {
      id: 'expense',
      done: await hasPostedTransaction(open),
      optional: false,
    },
    {
      id: 'budget',
      done: (await session.budgets.list()).length > 0,
      optional: true,
    },
  ];
  // Web: "Export a backup", done once an export was made (EP-027). Derived, never a flag.
  // Optional like the budget step, so it never keeps the figures off S02; the export
  // reminder handles a web user who never exports.
  if (options.exportStep) {
    const { lastExportAt } = await session.settings.exportStatus();
    steps.push({ id: 'export', done: lastExportAt !== null, optional: true });
  }
  const dismissed = (await session.settings.get(CHECKLIST_DISMISSED)) === 'true';
  const checklist = {
    steps,
    visible: !dismissed && steps.some((s) => !s.optional && !s.done),
  };

  const preferred = currency ?? preferences.defaultCurrency;
  const chosen = preferred !== null && currencies.includes(preferred) ? preferred : currencies[0];
  if (chosen === undefined) {
    return {
      currencies,
      summary: null,
      categoryNames: {},
      checklist,
      unreadable: 0,
      widgets: [],
      period,
      preferences,
    };
  }
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const { weekStart } = await reportSettings(session);
  const range = period.kind === 'custom' ? period.period : periodOf(period.kind, today, weekStart);
  const widgets = dashboardWidgets('main', widgetPreferencesOf(preferences));
  const needs = needsOf(widgets);
  const data = await loadAnalyticsData(open, needs, range);
  data.wallets = wallets;
  if (needs.has('commitments')) data.commitments = await commitmentsOf(deps, open);
  // The budget widget always shows the current month (EP-051, D2).
  const thisMonth = periodOf('month', today);
  const sameMonth = range.from === thisMonth.from && range.to === thisMonth.to;
  const month = sameMonth ? data : await loadAnalyticsData(open, needs, thisMonth);
  const { categories } = data;
  const summary = dashboardSummary({
    currency: chosen,
    period: range,
    wallets,
    dayTotals: data.dayTotals,
    transactions: data.transactions,
    categories,
    refunds: data.refunds,
    incomeReturns: data.incomeReturns,
    options: data.settings.reporting,
  });
  const byId = new Map(categories.map((c) => [c.id, c]));
  const categoryNames: Record<Uuid, string> = {};
  for (const total of summary.expenseCategories) {
    for (const id of [total.categoryId, ...total.subcategories.map((s) => s.categoryId)]) {
      const c = byId.get(id);
      if (c) categoryNames[id] = categoryOptionOf(c, byId, profile.locale).name;
    }
  }
  return {
    currencies,
    summary,
    categoryNames,
    checklist,
    unreadable: data.unreadable,
    widgets: computeWidgets(widgets, { currency: chosen, summary, data, month }),
    period,
    preferences,
  };
}

export async function dismissChecklist(deps: AppDeps, { session }: OpenProfile): Promise<void> {
  await session.settings.set(CHECKLIST_DISMISSED, 'true');
  deps.events.emit(['settings']);
}
