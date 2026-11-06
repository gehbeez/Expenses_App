// S02 home dashboard (EP-012) and the "Getting started" checklist (DECISIONS.md 2026-11-03).
import type { CurrencyCode, LedgerEntry, Transaction, Uuid } from '@expense-planner/contracts';
import {
  dashboardSummary,
  localDateOf,
  periodOf,
  type DashboardSummary,
  type Period,
  type PeriodKind,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { loadRefundLines } from './refunds.ts';
import { categoryOptionOf } from './transactions.ts';

const CHECKLIST_DISMISSED = 'checklistDismissed';

export interface ChecklistStep {
  id: 'wallet' | 'expense' | 'budget';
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
}

export type DashboardPeriod =
  { kind: Exclude<PeriodKind, 'custom'> } | { kind: 'custom'; period: Period };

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

/**
 * S02: the summary for one currency and period, and the checklist. Every step's completion is
 * derived from data, never stored; only "dismissed" is a setting. A step's data: a wallet
 * that is not deleted; a posted, non-voided transaction; a budget (EP-013, not built yet).
 */
export async function dashboard(
  deps: AppDeps,
  open: OpenProfile,
  period: DashboardPeriod,
  currency: CurrencyCode | null,
): Promise<DashboardView> {
  const { session, profile } = open;
  const wallets = [...(await session.wallets.list({ includeArchived: true }))].filter(
    (w) => w.deletedAt === null,
  );
  const currencies = [...new Set(wallets.map((w) => w.currency))].sort((a, b) =>
    a === profile.baseCurrency ? -1 : b === profile.baseCurrency ? 1 : a < b ? -1 : 1,
  );
  const transactions = await allTransactions(open);
  const steps: ChecklistStep[] = [
    { id: 'wallet', done: wallets.length > 0, optional: false },
    {
      id: 'expense',
      done: transactions.some((t) => t.status === 'posted' && t.deletedAt === null),
      optional: false,
    },
    {
      id: 'budget',
      done: (await session.budgets.list()).length > 0,
      optional: true,
    },
  ];
  const dismissed = (await session.settings.get(CHECKLIST_DISMISSED)) === 'true';
  const checklist = {
    steps,
    visible: !dismissed && steps.some((s) => !s.optional && !s.done),
  };

  const chosen = currency !== null && currencies.includes(currency) ? currency : currencies[0];
  if (chosen === undefined) return { currencies, summary: null, categoryNames: {}, checklist };
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const range = period.kind === 'custom' ? period.period : periodOf(period.kind, today);
  const entries: LedgerEntry[] = [];
  for (const w of wallets.filter((x) => x.currency === chosen)) {
    entries.push(...(await session.wallets.entries(w.id)));
  }
  const categories = await session.categories.list({ includeArchived: true });
  const summary = dashboardSummary({
    currency: chosen,
    period: range,
    wallets,
    entries,
    transactions,
    categories,
    refunds: await loadRefundLines(open),
  });
  const byId = new Map(categories.map((c) => [c.id, c]));
  const categoryNames: Record<Uuid, string> = {};
  for (const total of summary.expenseCategories) {
    for (const id of [total.categoryId, ...total.subcategories.map((s) => s.categoryId)]) {
      const c = byId.get(id);
      if (c) categoryNames[id] = categoryOptionOf(c, byId, profile.locale).name;
    }
  }
  return { currencies, summary, categoryNames, checklist };
}

export async function dismissChecklist(deps: AppDeps, { session }: OpenProfile): Promise<void> {
  await session.settings.set(CHECKLIST_DISMISSED, 'true');
  deps.events.emit(['settings']);
}
