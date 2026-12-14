// S10 statistics (EP-014): rankings, averages over covered days only, and trends.
import type {
  Category,
  CurrencyCode,
  LocalDate,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { matchingAmount, narrowToCategories } from './allocations.ts';
import { rollUpByCategory, type MainCategoryTotal } from './categories.ts';
import { periodOf, type FlowBucket, type Period } from './dashboard.ts';
import { DEFAULT_REPORTING, countsInReports, type ReportingOptions } from './history.ts';
import type { RefundLine } from './refunds.ts';
import { checkedAdd, checkedSubtract } from './money.ts';

export type TrendUnit = 'day' | 'week' | 'month';

export interface StatisticsInput {
  currency: CurrencyCode;
  period: Period;
  transactions: readonly Transaction[];
  categories: readonly Category[];
  /** Empty means every wallet. */
  walletIds: readonly Uuid[];
  /** Already expanded to subcategories (expandCategoryIds); empty means every category. */
  categoryIds: readonly Uuid[];
  /** First day with data (the earliest ledger entry), or null when there is none. */
  firstDate: LocalDate | null;
  today: LocalDate;
  unit: TrendUnit;
  options?: ReportingOptions;
  /** ADR-025. */
  refunds?: readonly RefundLine[];
  /** ADR-049: income given back, one line per part. */
  incomeReturns?: readonly RefundLine[];
}

/** An average outside the safe integer range is null: "Too large to show" (EP-049, D7). */
export interface Averages {
  incomeMinor: number | null;
  expenseMinor: number | null;
}

export interface Statistics {
  currency: CurrencyCode;
  period: Period;
  /** Days of the period that have data and are not in the future; null when none. */
  coverage: Period | null;
  /** Net of income returns (ADR-049): gross minus returned, and it may be negative. */
  incomeMinor: number;
  grossIncomeMinor: number;
  incomeReturnsMinor: number;
  /** Net of refunds (ADR-025): gross minus refunds, and it may be negative. */
  expenseMinor: number;
  grossExpenseMinor: number;
  refundsMinor: number;
  netMinor: number;
  income: MainCategoryTotal[];
  expense: MainCategoryTotal[];
  /** Total ÷ covered days; null without coverage. */
  daily: Averages | null;
  /** Total ÷ covered months, a partial month counted by its share of days (DECISIONS.md). */
  monthly: Averages | null;
  /** Buckets over the covered days only: no invented zeroes outside the data (blueprint S10). */
  buckets: FlowBucket[];
}

const MS_PER_DAY = 86_400_000;
const dayNumber = (date: LocalDate) => Date.parse(`${date}T00:00:00.000Z`) / MS_PER_DAY;
const dateOf = (day: number) => new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
const max = (a: LocalDate, b: LocalDate) => (a > b ? a : b);
const min = (a: LocalDate, b: LocalDate) => (a < b ? a : b);

/**
 * Exact a × b ÷ c rounded half away from zero, in BigInt (no binary floating point); null
 * when the result is outside the safe integer range (D7: a one-day month average of the
 * largest amounts), so the screen shows "Too large to show" instead of crashing.
 */
function mulDivRound(a: bigint, b: bigint, c: bigint): number | null {
  const n = a * b;
  const q = n / c;
  const r = n % c;
  const rounded = 2n * (r < 0n ? -r : r) >= c ? q + (n < 0n ? -1n : 1n) : q;
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  return rounded > max || rounded < -max ? null : Number(rounded);
}

// Month lengths 28–31 share this common multiple, so month shares add up exactly.
const MONTH_LCM = (28n * 29n * 30n * 31n) / 2n;

/** Covered months scaled by MONTH_LCM: each month adds (covered days ÷ days in month). */
function scaledMonths(coverage: Period): bigint {
  let total = 0n;
  let day = dayNumber(coverage.from);
  const last = dayNumber(coverage.to);
  while (day <= last) {
    const month = periodOf('month', dateOf(day));
    const end = Math.min(dayNumber(month.to), last);
    const covered = BigInt(end - day + 1);
    const length = BigInt(dayNumber(month.to) - dayNumber(month.from) + 1);
    total += (covered * MONTH_LCM) / length;
    day = end + 1;
  }
  return total;
}

function bucketsOf(coverage: Period, unit: TrendUnit): FlowBucket[] {
  const buckets: FlowBucket[] = [];
  let day = dayNumber(coverage.from);
  const last = dayNumber(coverage.to);
  while (day <= last) {
    const date = dateOf(day);
    const end =
      unit === 'day'
        ? day
        : dayNumber((unit === 'week' ? periodOf('week', date) : periodOf('month', date)).to);
    const to = Math.min(end, last);
    buckets.push({ from: date, to: dateOf(to), incomeMinor: 0, expenseMinor: 0 });
    day = to + 1;
  }
  return buckets;
}

/**
 * S10 for one currency (never combined, blueprint S10), period and optional wallets and
 * categories. Uses the ADR-002 reporting rule like S02 and S03, so totals reconcile with the
 * history screen for the same filters.
 */
export function statistics(input: StatisticsInput): Statistics {
  const { currency, period } = input;
  const options = input.options ?? DEFAULT_REPORTING;
  const wallets = new Set(input.walletIds);
  const categories = new Set(input.categoryIds);
  // A split counts only its lines in the chosen categories (ADR-022, EP-048).
  const selected = input.transactions
    .filter(
      (t) =>
        t.currency === currency &&
        t.occurredLocalDate >= period.from &&
        t.occurredLocalDate <= period.to &&
        (wallets.size === 0 || wallets.has(t.walletId)) &&
        (categories.size === 0 || matchingAmount(t, categories) > 0) &&
        countsInReports(t, options),
    )
    .map((t) => (categories.size === 0 ? t : narrowToCategories(t, categories)));
  let incomeMinor = 0;
  let expenseMinor = 0;
  for (const t of selected) {
    if (t.kind === 'income') incomeMinor = checkedAdd(incomeMinor, t.amountMinor);
    else expenseMinor = checkedAdd(expenseMinor, t.amountMinor);
  }
  // ADR-025: refunds count in the period they are dated, by the same wallet and category filters.
  const refunds = (input.refunds ?? []).filter(
    (r) =>
      r.currency === currency &&
      r.occurredLocalDate >= period.from &&
      r.occurredLocalDate <= period.to &&
      (wallets.size === 0 || wallets.has(r.walletId)) &&
      (categories.size === 0 || categories.has(r.categoryId)),
  );
  const grossExpenseMinor = expenseMinor;
  let refundsMinor = 0;
  for (const r of refunds) refundsMinor = checkedAdd(refundsMinor, r.amountMinor);
  expenseMinor = checkedSubtract(grossExpenseMinor, refundsMinor);
  // ADR-049: income returns count in the month they are dated, by the same filters.
  const returns = (input.incomeReturns ?? []).filter(
    (r) =>
      r.currency === currency &&
      r.occurredLocalDate >= period.from &&
      r.occurredLocalDate <= period.to &&
      (wallets.size === 0 || wallets.has(r.walletId)) &&
      (categories.size === 0 || categories.has(r.categoryId)),
  );
  const grossIncomeMinor = incomeMinor;
  let incomeReturnsMinor = 0;
  for (const r of returns) incomeReturnsMinor = checkedAdd(incomeReturnsMinor, r.amountMinor);
  incomeMinor = checkedSubtract(grossIncomeMinor, incomeReturnsMinor);
  const from = input.firstDate === null ? null : max(period.from, input.firstDate);
  const to = min(period.to, input.today);
  const coverage = from !== null && from <= to ? { from, to } : null;

  let daily: Averages | null = null;
  let monthly: Averages | null = null;
  let buckets: FlowBucket[] = [];
  if (coverage) {
    const days = BigInt(dayNumber(coverage.to) - dayNumber(coverage.from) + 1);
    daily = {
      incomeMinor: mulDivRound(BigInt(incomeMinor), 1n, days),
      expenseMinor: mulDivRound(BigInt(expenseMinor), 1n, days),
    };
    const months = scaledMonths(coverage);
    monthly = {
      incomeMinor: mulDivRound(BigInt(incomeMinor), MONTH_LCM, months),
      expenseMinor: mulDivRound(BigInt(expenseMinor), MONTH_LCM, months),
    };
    buckets = bucketsOf(coverage, input.unit);
    for (const t of selected) {
      const bucket = buckets.find(
        (b) => t.occurredLocalDate >= b.from && t.occurredLocalDate <= b.to,
      );
      if (!bucket) continue; // future-dated or before the data: counted in totals only
      if (t.kind === 'income') bucket.incomeMinor = checkedAdd(bucket.incomeMinor, t.amountMinor);
      else bucket.expenseMinor = checkedAdd(bucket.expenseMinor, t.amountMinor);
    }
    for (const r of refunds) {
      const bucket = buckets.find(
        (b) => r.occurredLocalDate >= b.from && r.occurredLocalDate <= b.to,
      );
      if (bucket) bucket.expenseMinor = checkedSubtract(bucket.expenseMinor, r.amountMinor);
    }
    for (const r of returns) {
      const bucket = buckets.find(
        (b) => r.occurredLocalDate >= b.from && r.occurredLocalDate <= b.to,
      );
      if (bucket) bucket.incomeMinor = checkedSubtract(bucket.incomeMinor, r.amountMinor);
    }
  }
  return {
    currency,
    period,
    coverage,
    incomeMinor,
    grossIncomeMinor,
    incomeReturnsMinor,
    expenseMinor,
    grossExpenseMinor,
    refundsMinor,
    netMinor: checkedSubtract(incomeMinor, expenseMinor),
    income: rollUpByCategory(selected, input.categories, 'income', options, [], returns),
    expense: rollUpByCategory(selected, input.categories, 'expense', options, refunds),
    daily,
    monthly,
    buckets,
  };
}
