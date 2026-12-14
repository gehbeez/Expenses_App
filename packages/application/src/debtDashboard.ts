// EP-057: S21 Debt & Installment dashboard (ADR-021; plan docs/architecture/ep-057-plan.md, D1 to
// D9 with the owner's safeguards). A view only: it posts and stores nothing. It keeps apart what
// ADR-021 keeps apart: expenses from debts, cash paid, what is owed now, money borrowed, and money
// lent and received; no two of them are ever added. Payables and receivables stay apart too.
import type {
  CurrencyCode,
  Debt,
  DebtDirection,
  DebtSettlement,
  HistoryFilter,
  LocalDate,
  Uuid,
} from '@expense-planner/contracts';
import {
  addDays,
  checkedAdd,
  checkedSubtract,
  debtPeriodFigures,
  debtRepaymentProgress,
  debtTotals,
  debtTransactionKinds,
  flowTotals,
  localDateOf,
  periodOf,
  type DebtCashFigures,
  type DebtNonCashFigures,
  type DebtRecordKind,
  type DebtStatus,
  type HistoryRecord,
  type Period,
} from '@expense-planner/domain';
import { loadAnalyticsData } from './analytics.ts';
import { shiftMonth } from './budgets.ts';
import { debtCommitmentRows, type CommitmentRow } from './commitments.ts';
import { schedulesByDebt } from './debtSchedules.ts';
import { OPEN_STATUSES, debtSummariesOf } from './debts.ts';
import { drillDownFilter, transactionHistory } from './history.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { categoryOptionOf } from './transactions.ts';

/** D2 and safeguard 2: the period choices, This month by default; a custom range too. */
export type DebtDashboardRange =
  { kind: 'thisMonth' | 'lastMonth' | 'thisYear' | 'allTime' } | { kind: 'custom'; period: Period };

export const DEBT_DASHBOARD_RANGES = ['thisMonth', 'lastMonth', 'thisYear', 'allTime'] as const;

export interface DebtDashboardQuery {
  range: DebtDashboardRange;
  /** Null: the base currency when it has debts, or else the first currency with debts. */
  currency: CurrencyCode | null;
}

/** Coming up: what is due from today to this many days ahead (plan, section 3). */
export const DEBT_DASHBOARD_DAYS = 30;

/** Gross, refunds (or returns) and net of one kind of debt record; net may be below zero. */
export interface DebtFlow {
  grossMinor: number;
  /** Refunds of expenses, or returns of income (ADR-025, ADR-049). */
  backMinor: number;
  netMinor: number;
}

export interface DebtRow {
  debtId: Uuid;
  counterparty: string;
  /** The debt's note, or the financed purchase's note or category; null when none. */
  label: string | null;
  outstandingMinor: number;
  /** Cash paid on it (payments' principal and charge parts); never a non-cash reduction. */
  paidMinor: number;
  status: DebtStatus;
  /** An installment or the due date has passed with something unpaid. */
  overdue: boolean;
  /** The next unpaid installment, or the due date; null when it has none. */
  nextDue: LocalDate | null;
}

export interface DebtDirectionView {
  direction: DebtDirection;
  /** As of today, the same figure as S15 and the Home Debts widget (`debtTotals`). */
  outstandingMinor: number;
  openCount: number;
  /** As of today: installments or due dates passed, and what is still unpaid of them. */
  overdueMinor: number;
  overdueCount: number;
  /** Due from today to `DEBT_DASHBOARD_DAYS` ahead; a forecast, never counted as actual. */
  dueSoonMinor: number;
  dueSoonCount: number;
  /** Interest the schedules expect with those installments; null when none states it. */
  expectedInterestMinor: number | null;
  /** In the period: reductions of what is owed that moved no cash. */
  nonCash: DebtNonCashFigures;
  /** Open debts, overdue first, then by next due date. */
  debts: DebtRow[];
}

export interface DebtDashboard {
  today: LocalDate;
  query: { range: DebtDashboardRange; period: Period; currency: CurrencyCode };
  /** Currencies with debts, base currency first (D3). */
  currencies: CurrencyCode[];
  /** Records a newer app wrote, left out of the period's figures (ADR-018, INV-D17). */
  unreadable: number;
  /** Each direction with any debt in the currency, open or closed; null otherwise. */
  payable: DebtDirectionView | null;
  receivable: DebtDirectionView | null;
  /** Expenses from debts in the period, and by kind (ADR-021); as S03 lists them. */
  expenses: DebtFlow & { byKind: Record<DebtRecordKind, DebtFlow> };
  /** Interest and charges received in the period, less returns (ADR-048, ADR-049). */
  income: DebtFlow;
  cash: DebtCashFigures;
  /** Overdue first, then by due date; both directions, each row naming its own. */
  comingUp: CommitmentRow[];
  /** S03 filters each period figure that S03 can list opens (D4). */
  drill: { expenses: HistoryFilter; income: HistoryFilter };
  /** True once a closed debt exists in the currency, for the "Closed debts" link. */
  anyClosed: boolean;
}

const KINDS: readonly DebtRecordKind[] = ['purchase', 'charge', 'interest'];

function flowOf(gross: number, back: number): DebtFlow {
  return { grossMinor: gross, backMinor: back, netMinor: checkedSubtract(gross, back) };
}

/** The period a range stands for. All time runs from the earliest debt record to today. */
export function debtDashboardPeriod(
  range: DebtDashboardRange,
  today: LocalDate,
  earliest: LocalDate | null,
): Period {
  switch (range.kind) {
    case 'custom':
      return range.period;
    case 'thisMonth':
      return periodOf('month', today);
    case 'lastMonth':
      return periodOf('month', `${shiftMonth(today.slice(0, 7), -1)}-01`);
    case 'thisYear':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    case 'allTime':
      return { from: earliest !== null && earliest < today ? earliest : today, to: today };
  }
}

function earliestDate(debts: readonly Debt[], settlements: readonly DebtSettlement[]): LocalDate {
  let earliest: LocalDate | null = null;
  for (const r of [...debts, ...settlements]) {
    if (earliest === null || r.occurredLocalDate < earliest) earliest = r.occurredLocalDate;
  }
  return earliest ?? '9999-12-31';
}

/**
 * Sums S03 rows the way S03 day totals do (`flowTotals`), so a figure and the list it opens
 * always agree. A refund or return counts under the kind of the record it gives back.
 */
function debtFlows(
  items: readonly HistoryRecord[],
  reporting: Parameters<typeof flowTotals>[1],
  currency: CurrencyCode,
  kinds: ReadonlyMap<Uuid, DebtRecordKind>,
): { expenses: DebtDashboard['expenses']; income: DebtFlow } {
  const sum = (list: readonly HistoryRecord[]) =>
    flowTotals(list, reporting).find((f) => f.currency === currency);
  const kindOf = (item: HistoryRecord): DebtRecordKind | null => {
    if (item.type === 'transaction') return kinds.get(item.transaction.id) ?? null;
    if (item.type === 'refund') {
      const r = item.refund;
      if (r.returnsIncome === true && r.chargeId !== undefined) return 'charge';
      return r.originalTransactionId === null ? null : (kinds.get(r.originalTransactionId) ?? null);
    }
    return null;
  };
  const all = sum(items);
  const byKind = Object.fromEntries(
    KINDS.map((kind) => {
      const own = sum(items.filter((i) => kindOf(i) === kind));
      return [kind, flowOf(own?.expenseMinor ?? 0, own?.refundsMinor ?? 0)];
    }),
  ) as Record<DebtRecordKind, DebtFlow>;
  return {
    expenses: { ...flowOf(all?.expenseMinor ?? 0, all?.refundsMinor ?? 0), byKind },
    income: flowOf(all?.incomeMinor ?? 0, all?.incomeReturnsMinor ?? 0),
  };
}

/** S21: one currency's debt figures for a period; what is owed and due is as of today. */
export async function debtDashboard(
  deps: AppDeps,
  open: OpenProfile,
  q: DebtDashboardQuery,
): Promise<DebtDashboard | null> {
  const { session, profile } = open;
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const [allDebts, settlements, people] = await Promise.all([
    session.debts.list(),
    session.debts.listSettlements(),
    session.people.list(),
  ]);
  const debts = allDebts.filter((d) => d.deletedAt === null && d.status === 'posted');
  const currencies = [...new Set(debts.map((d) => d.currency))].sort((a, b) =>
    a === profile.baseCurrency ? -1 : b === profile.baseCurrency ? 1 : a < b ? -1 : 1,
  );
  const currency =
    q.currency !== null && currencies.includes(q.currency) ? q.currency : currencies[0];
  if (currency === undefined) return null;
  const own = debts.filter((d) => d.currency === currency);
  const ownIds = new Set(own.map((d) => d.id));
  const ownSettlements = settlements.filter((s) => ownIds.has(s.debtId));
  const period = debtDashboardPeriod(q.range, today, earliestDate(own, ownSettlements));

  // Expenses and income from debts: summed from the rows the Debt-related filter lists.
  const kinds = debtTransactionKinds(allDebts, settlements);
  const drillOf = (types: HistoryFilter['types']) =>
    drillDownFilter(period, currency, { types, debtRelated: true });
  const drill = {
    expenses: drillOf(['expense', 'refund']),
    income: drillOf(['income', 'incomeReturn']),
  };
  const page = await transactionHistory(
    open,
    drillOf(['expense', 'refund', 'income', 'incomeReturn']),
    null,
    Number.MAX_SAFE_INTEGER,
  );
  const { expenses, income } = debtFlows(page.items, page.reporting, currency, kinds);
  const figures = debtPeriodFigures({ debts: own, settlements, currency, period });
  const { unreadable } = await loadAnalyticsData(open, [], period);

  // As of today: what is owed, overdue and coming up (the S15 and Home figures).
  const summaries = debtSummariesOf(own, settlements, people, today);
  const schedules = await schedulesByDebt(deps, open, { debts: allDebts, settlements });
  const last = addDays(today, DEBT_DASHBOARD_DAYS - 1);
  const comingUp = debtCommitmentRows(summaries, schedules, today, last)
    .filter((r) => r.currency === currency)
    .sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) ||
        (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
        a.key.localeCompare(b.key),
    );
  const totals = debtTotals(own, settlements);
  const labels = await debtLabels(open, own);

  const directionView = (direction: DebtDirection): DebtDirectionView | null => {
    if (!own.some((d) => d.direction === direction)) return null;
    const total = totals.find((t) => t.direction === direction);
    const rows = comingUp.filter((r) => r.direction === direction);
    const overdue = rows.filter((r) => r.overdue);
    const soon = rows.filter((r) => !r.overdue);
    const interest = soon.flatMap((r) => r.installment?.expectedInterestMinor ?? []);
    const overdueDebts = new Set(overdue.flatMap((r) => r.debtId ?? []));
    const debtRows = summaries
      .filter((s) => s.debt.direction === direction && OPEN_STATUSES.has(s.status))
      .map((s): DebtRow => {
        const mine = settlements.filter((x) => x.debtId === s.debt.id);
        const schedule = schedules.get(s.debt.id);
        return {
          debtId: s.debt.id,
          counterparty: s.counterparty,
          label: labels.get(s.debt.id) ?? null,
          outstandingMinor: s.outstandingMinor,
          paidMinor: debtRepaymentProgress(s.debt, mine, s.outstandingMinor).paidMinor,
          status: s.status,
          overdue: overdueDebts.has(s.debt.id) || s.status === 'overdue',
          nextDue: schedule ? (schedule.next?.item.dueDate ?? null) : s.debt.dueDate,
        };
      })
      .sort(
        (a, b) =>
          Number(b.overdue) - Number(a.overdue) ||
          (a.nextDue ?? '9999-99-99').localeCompare(b.nextDue ?? '9999-99-99') ||
          a.counterparty.localeCompare(b.counterparty),
      );
    return {
      direction,
      outstandingMinor: total?.outstandingMinor ?? 0,
      openCount: total?.count ?? 0,
      overdueMinor: overdue.reduce((sum, r) => checkedAdd(sum, r.amountMinor), 0),
      overdueCount: overdue.length,
      dueSoonMinor: soon.reduce((sum, r) => checkedAdd(sum, r.amountMinor), 0),
      dueSoonCount: soon.length,
      expectedInterestMinor:
        interest.length === 0 ? null : interest.reduce((sum, x) => checkedAdd(sum, x), 0),
      nonCash: figures.nonCash[direction],
      debts: debtRows,
    };
  };

  return {
    today,
    query: { range: q.range, period, currency },
    currencies,
    unreadable,
    payable: directionView('payable'),
    receivable: directionView('receivable'),
    expenses,
    income,
    cash: figures.cash,
    comingUp,
    drill,
    anyClosed: summaries.some((s) => !OPEN_STATUSES.has(s.status) && s.status !== 'void'),
  };
}

/** Each debt's label: its note, or its financed purchase's note or category name. */
async function debtLabels(open: OpenProfile, debts: readonly Debt[]): Promise<Map<Uuid, string>> {
  const labels = new Map<Uuid, string>();
  const categories = new Map(
    (await open.session.categories.list({ includeArchived: true })).map((c) => [c.id, c]),
  );
  for (const debt of debts) {
    if (debt.note !== null && debt.note.trim() !== '') {
      labels.set(debt.id, debt.note);
      continue;
    }
    if (debt.sourceTransactionId === undefined) continue;
    const purchase = await open.session.transactions.get(debt.sourceTransactionId);
    if (!purchase) continue;
    const category = purchase.categoryId === null ? undefined : categories.get(purchase.categoryId);
    const label =
      purchase.note ??
      (category ? categoryOptionOf(category, categories, open.profile.locale).fullName : null);
    if (label !== null) labels.set(debt.id, label);
  }
  return labels;
}
