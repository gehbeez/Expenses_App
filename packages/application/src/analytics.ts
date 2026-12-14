// EP-049: one data loader for every report and dashboard (ADR-024, dashboard-architecture.md
// §4). Each request reads each need once; S02, S08 and S10 use it and show the same figures.
import {
  KNOWN_SCHEMA_VERSIONS,
  UNKNOWN_ENTRY_DATES_META,
  HELD_UNDATED_META,
  parseUnknownEntryDates,
  TransactionKindSchema,
  type Budget,
  type Category,
  type Refund,
  type Transaction,
  type Wallet,
} from '@expense-planner/contracts';
import {
  unreadableRecordCount,
  type DebtTotal,
  type Period,
  type RefundLine,
  type WalletDayTotal,
} from '@expense-planner/domain';
import type { Commitments } from './commitments.ts';
import { debtTotalsOf } from './debts.ts';
import { activeGoalSummaries, type GoalSummary } from './goals.ts';
import { transactionsInPeriod } from './history.ts';
import type { OpenProfile } from './onboarding.ts';
import { incomeReturnLinesOf, refundLinesOf, refundsInPeriod } from './refunds.ts';
import { reportSettings, type ReportSettings } from './settings.ts';

/** What a report or widget reads (dashboard-architecture.md §5). */
export type DataNeed =
  | 'wallets'
  | 'dayTotals'
  | 'transactions'
  | 'refunds'
  | 'budgets'
  | 'categories'
  | 'debts'
  /** EP-095: active savings goals with their progress (ADR-041). */
  | 'goals'
  /**
   * EP-056: what is coming up (recurring and debts). It needs the clock, so the dashboard reads
   * it (`commitmentsOf`), not this loader, which leaves it null.
   */
  | 'commitments';

export interface AnalyticsData {
  /** Null when no dated need was asked for. */
  period: Period | null;
  /** Wallets that are not deleted, archived ones included. */
  wallets: Wallet[];
  dayTotals: WalletDayTotal[];
  /** Transactions that may fall in the period and that this app can fully read. */
  transactions: Transaction[];
  refunds: RefundLine[];
  /** ADR-049 (EP-113): income returns, one line per part; read with `refunds`. */
  incomeReturns: RefundLine[];
  budgets: Budget[];
  /** EP-016: open debts' outstanding amounts per currency and direction. */
  debtTotals: DebtTotal[];
  /** EP-095: active goals; they never feed a figure of the reports (ADR-041). */
  goals: GoalSummary[];
  /** EP-056: set by the dashboard when a widget needs it; never a figure of the reports. */
  commitments: Commitments | null;
  categories: Category[];
  /**
   * Records in the period that reports leave out because a newer app wrote them (ADR-018,
   * ADR-022). Above zero, a report says it may be incomplete (INV-D17).
   */
  unreadable: number;
  /** S16 report settings (EP-024), read on every load. */
  settings: ReportSettings;
}

const KNOWN_KINDS: ReadonlySet<string> = new Set(TransactionKindSchema.options);

function readable(t: Transaction): boolean {
  return t.schemaVersion <= KNOWN_SCHEMA_VERSIONS.transactions && KNOWN_KINDS.has(t.kind);
}

/**
 * Reads what `needs` names for one period, once. Needs not asked for come back empty, so a
 * caller can never read data it did not declare. A record a newer app wrote is left out of
 * the figures and counted in `unreadable`; history (S03) still lists it.
 */
export async function loadAnalyticsData(
  open: OpenProfile,
  needs: Iterable<DataNeed>,
  period: Period | null = null,
): Promise<AnalyticsData> {
  const { session } = open;
  const wanted = new Set(needs);
  if (period === null && (wanted.has('transactions') || wanted.has('refunds'))) {
    throw new Error('transactions and refunds are read for a period');
  }
  const [
    wallets,
    dayTotals,
    allTransactions,
    allRefunds,
    budgets,
    categories,
    settings,
    unknown,
    debts,
    goals,
    heldUndated,
  ] = await Promise.all([
    wanted.has('wallets')
      ? session.wallets
          .list({ includeArchived: true })
          .then((list) => list.filter((w) => w.deletedAt === null))
      : [],
    wanted.has('dayTotals') ? session.wallets.dayTotals() : [],
    wanted.has('transactions') && period ? transactionsInPeriod(open, period) : [],
    wanted.has('refunds') && period ? refundsInPeriod(session, period) : ([] as Refund[]),
    wanted.has('budgets') ? session.budgets.list({ includeArchived: true }) : [],
    wanted.has('categories') ? session.categories.list({ includeArchived: true }) : [],
    reportSettings(session),
    period ? session.settings.syncMeta(UNKNOWN_ENTRY_DATES_META) : null,
    wanted.has('debts') ? debtTotalsOf(open) : [],
    wanted.has('goals') ? activeGoalSummaries(open) : [],
    period ? session.settings.syncMeta(HELD_UNDATED_META) : null,
  ]);
  const refunds = allRefunds.filter((r) => r.schemaVersion <= KNOWN_SCHEMA_VERSIONS.refunds);
  const unreadable = !period
    ? 0
    : unreadableRecordCount(
        allTransactions,
        KNOWN_SCHEMA_VERSIONS.transactions,
        period,
        KNOWN_KINDS,
      ) +
      unreadableRecordCount(allRefunds, KNOWN_SCHEMA_VERSIONS.refunds, period) +
      // EP-021 (D9): pulled entries of a type or source this app does not know.
      parseUnknownEntryDates(unknown).filter((d) => d >= period.from && d <= period.to).length +
      // ADR-051: a held wallet, category or budget may change figures on any date.
      (Number(heldUndated ?? '0') || 0);
  return {
    period,
    wallets: [...wallets],
    dayTotals: [...dayTotals],
    transactions: allTransactions.filter(readable),
    refunds: await refundLinesOf(open, refunds),
    incomeReturns: await incomeReturnLinesOf(open, refunds),
    budgets: [...budgets],
    debtTotals: [...debts],
    goals: [...goals],
    commitments: null,
    categories: [...categories],
    unreadable,
    settings,
  };
}
