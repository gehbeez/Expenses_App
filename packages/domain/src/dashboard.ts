// S02 dashboard rules (EP-012): period bounds and a summary that reconciles with the ledger.
import type {
  Category,
  CurrencyCode,
  LocalDate,
  Priority,
  Transaction,
  Wallet,
} from '@expense-planner/contracts';
import type { WalletDayTotal } from './ledger/balance.ts';
import { rollUpByCategory, type MainCategoryTotal } from './categories.ts';
import { DEFAULT_REPORTING, countsInReports, type ReportingOptions } from './history.ts';
import type { RefundLine } from './refunds.ts';
import { checkedAdd, checkedSubtract } from './money.ts';

export type PeriodKind = 'week' | 'month' | 'custom';

export interface Period {
  from: LocalDate;
  to: LocalDate;
}

const MS_PER_DAY = 86_400_000;
const dayNumber = (date: LocalDate) => Date.parse(`${date}T00:00:00.000Z`) / MS_PER_DAY;
const dateOf = (day: number) => new Date(day * MS_PER_DAY).toISOString().slice(0, 10);

/** Days from `from` to `to`, both included. */
export function daysIn(period: Period): number {
  return dayNumber(period.to) - dayNumber(period.from) + 1;
}

/** First day of the week: 0 is Sunday, 1 Monday, 6 Saturday (S16 setting, EP-024). */
export type WeekStart = 0 | 1 | 6;

/**
 * "This week" (from `weekStart`, Sunday by default, DECISIONS.md 2026-11-04) or "this month"
 * around `today`, in local dates (ADR-005). Pure calendar arithmetic, no time zone involved.
 */
export function periodOf(
  kind: Exclude<PeriodKind, 'custom'>,
  today: LocalDate,
  weekStart: WeekStart = 0,
): Period {
  if (kind === 'month') {
    const [y, m] = today.split('-').map(Number) as [number, number];
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
  }
  const day = dayNumber(today);
  const weekday = new Date(day * MS_PER_DAY).getUTCDay(); // 0 = Sunday
  const back = (weekday - weekStart + 7) % 7;
  return { from: dateOf(day - back), to: dateOf(day - back + 6) };
}

export interface FlowBucket {
  /** First day of the bucket. */
  from: LocalDate;
  to: LocalDate;
  incomeMinor: number;
  expenseMinor: number;
}

export interface PriorityTotal {
  priority: Priority | null;
  totalMinor: number;
}

export interface DashboardSummary {
  currency: CurrencyCode;
  period: Period;
  /** Balance of the currency's wallets at the start of the first day (ledger, ADR-002). */
  openingMinor: number;
  /** Balance at the end of the last day. closing − opening = the period's ledger movement. */
  closingMinor: number;
  /** Net of income returns (ADR-049): gross minus returned, and it may be negative. */
  incomeMinor: number;
  grossIncomeMinor: number;
  incomeReturnsMinor: number;
  /** Net of refunds (ADR-025): gross minus refunds, and it may be negative. */
  expenseMinor: number;
  grossExpenseMinor: number;
  refundsMinor: number;
  /** ADR-049: income roll-up by main category, net of returns, largest first. */
  incomeCategories: MainCategoryTotal[];
  /** Expenses by priority, "none" last; only priorities with spending. */
  priorities: PriorityTotal[];
  /** Expense roll-up by main category (ADR-017), largest first. */
  expenseCategories: MainCategoryTotal[];
  /** Daily buckets up to 31 days, weekly beyond that. */
  buckets: FlowBucket[];
}

export interface DashboardInput {
  currency: CurrencyCode;
  period: Period;
  wallets: readonly Wallet[];
  /** Daily totals of the wallets (ADR-037); balances come from these, not from every entry. */
  dayTotals: readonly WalletDayTotal[];
  transactions: readonly Transaction[];
  categories: readonly Category[];
  options?: ReportingOptions;
  /** ADR-025. */
  refunds?: readonly RefundLine[];
  /** ADR-049: income given back, one line per part. */
  incomeReturns?: readonly RefundLine[];
}

const PRIORITY_ORDER: (Priority | null)[] = ['essential', 'normal', 'discretionary', null];

/**
 * S02 summary for one currency and period (blueprint: "Summary reconciles exactly with the
 * transaction ledger for the same filter and currency"). Balances come from ledger entries
 * that affect the balance, in wallets of the currency that are not deleted; income and
 * expense use the ADR-002 reporting rule, exactly as the S03 day totals do.
 */
export function dashboardSummary(input: DashboardInput): DashboardSummary {
  const { currency, period } = input;
  const options = input.options ?? DEFAULT_REPORTING;
  const wallets = new Set(
    input.wallets.filter((w) => w.deletedAt === null && w.currency === currency).map((w) => w.id),
  );
  let openingMinor = 0;
  let closingMinor = 0;
  for (const t of input.dayTotals) {
    if (!wallets.has(t.walletId)) continue;
    if (t.localDate < period.from) openingMinor = checkedAdd(openingMinor, t.balanceDeltaMinor);
    if (t.localDate <= period.to) closingMinor = checkedAdd(closingMinor, t.balanceDeltaMinor);
  }

  const inPeriod = input.transactions.filter(
    (t) =>
      t.currency === currency &&
      t.occurredLocalDate >= period.from &&
      t.occurredLocalDate <= period.to &&
      countsInReports(t, options),
  );
  const weekly = daysIn(period) > 31;
  const start = dayNumber(period.from);
  const buckets: FlowBucket[] = [];
  for (let day = start; day <= dayNumber(period.to); day += weekly ? 7 : 1) {
    const last = Math.min(day + (weekly ? 6 : 0), dayNumber(period.to));
    buckets.push({ from: dateOf(day), to: dateOf(last), incomeMinor: 0, expenseMinor: 0 });
  }
  let incomeMinor = 0;
  let expenseMinor = 0;
  const byPriority = new Map<Priority | null, number>();
  for (const t of inPeriod) {
    const bucket = buckets[Math.floor((dayNumber(t.occurredLocalDate) - start) / (weekly ? 7 : 1))];
    if (t.kind === 'income') {
      incomeMinor = checkedAdd(incomeMinor, t.amountMinor);
      if (bucket) bucket.incomeMinor = checkedAdd(bucket.incomeMinor, t.amountMinor);
    } else {
      expenseMinor = checkedAdd(expenseMinor, t.amountMinor);
      if (bucket) bucket.expenseMinor = checkedAdd(bucket.expenseMinor, t.amountMinor);
      byPriority.set(t.priority, checkedAdd(byPriority.get(t.priority) ?? 0, t.amountMinor));
    }
  }
  // ADR-025: refunds lower expenses in the period they are dated.
  const grossExpenseMinor = expenseMinor;
  let refundsMinor = 0;
  const refunds = (input.refunds ?? []).filter(
    (r) =>
      r.currency === currency &&
      r.occurredLocalDate >= period.from &&
      r.occurredLocalDate <= period.to,
  );
  for (const r of refunds) {
    refundsMinor = checkedAdd(refundsMinor, r.amountMinor);
    const index = Math.floor((dayNumber(r.occurredLocalDate) - start) / (weekly ? 7 : 1));
    const bucket = buckets[index];
    if (bucket) bucket.expenseMinor = checkedSubtract(bucket.expenseMinor, r.amountMinor);
    byPriority.set(r.priority, checkedSubtract(byPriority.get(r.priority) ?? 0, r.amountMinor));
  }
  // ADR-049: income returns lower income in the period they are dated. Expenses never change.
  const grossIncomeMinor = incomeMinor;
  let incomeReturnsMinor = 0;
  const returns = (input.incomeReturns ?? []).filter(
    (r) =>
      r.currency === currency &&
      r.occurredLocalDate >= period.from &&
      r.occurredLocalDate <= period.to,
  );
  for (const r of returns) {
    incomeReturnsMinor = checkedAdd(incomeReturnsMinor, r.amountMinor);
    const index = Math.floor((dayNumber(r.occurredLocalDate) - start) / (weekly ? 7 : 1));
    const bucket = buckets[index];
    if (bucket) bucket.incomeMinor = checkedSubtract(bucket.incomeMinor, r.amountMinor);
  }
  return {
    currency,
    period,
    openingMinor,
    closingMinor,
    incomeMinor: checkedSubtract(grossIncomeMinor, incomeReturnsMinor),
    grossIncomeMinor,
    incomeReturnsMinor,
    incomeCategories: rollUpByCategory(
      inPeriod,
      input.categories,
      'income',
      options,
      [],
      returns,
    ).filter((c) => c.currency === currency),
    expenseMinor: checkedSubtract(grossExpenseMinor, refundsMinor),
    grossExpenseMinor,
    refundsMinor,
    priorities: PRIORITY_ORDER.filter((p) => byPriority.has(p)).map((priority) => ({
      priority,
      totalMinor: byPriority.get(priority) ?? 0,
    })),
    expenseCategories: rollUpByCategory(
      inPeriod,
      input.categories,
      'expense',
      options,
      refunds,
    ).filter((c) => c.currency === currency),
    buckets,
  };
}

/** The period's net ledger movement; equals closing − opening by construction. */
export function netMovement(summary: Pick<DashboardSummary, 'openingMinor' | 'closingMinor'>) {
  return checkedSubtract(summary.closingMinor, summary.openingMinor);
}
