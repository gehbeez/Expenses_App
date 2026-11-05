// S03/S19 history rules (FR-006, ADR-002). Pure functions shared with the dashboard and
// reports, so every screen counts and filters with the same predicates.
import type {
  CurrencyCode,
  HistoryFilter,
  HistoryType,
  LocalDate,
  Transaction,
  Transfer,
  UtcTimestamp,
  Uuid,
} from '@expense-planner/contracts';
import { checkedAdd } from './money.ts';

export type HistoryRecord =
  { type: 'transaction'; transaction: Transaction } | { type: 'transfer'; transfer: Transfer };

/** What the filter needs that records do not hold. */
export interface FilterContext {
  /** ISO 4217 exponent of a currency (contracts `currencyInfo`). */
  exponentOf(currency: CurrencyCode): number;
  /** Name of a category as shown to the user, or null when unknown. */
  categoryLabel(categoryId: Uuid): string | null;
}

/** ADR-002 reporting option (DECISIONS.md 2026-11-03): default include. */
export interface ReportingOptions {
  includeBalanceExcluded: boolean;
}

export const DEFAULT_REPORTING: ReportingOptions = Object.freeze({ includeBalanceExcluded: true });

export function historyIdOf(item: HistoryRecord): Uuid {
  return item.type === 'transaction' ? item.transaction.id : item.transfer.id;
}

export function historyTimeOf(item: HistoryRecord): UtcTimestamp {
  return item.type === 'transaction' ? item.transaction.occurredAt : item.transfer.occurredAt;
}

export function historyDateOf(item: HistoryRecord): LocalDate {
  return item.type === 'transaction'
    ? item.transaction.occurredLocalDate
    : item.transfer.occurredLocalDate;
}

export function historyTypeOf(item: HistoryRecord): HistoryType {
  return item.type === 'transfer' ? 'transfer' : item.transaction.kind;
}

export function isVoided(item: HistoryRecord): boolean {
  return (item.type === 'transaction' ? item.transaction.status : item.transfer.status) === 'void';
}

/**
 * Newest first, ties broken by id (descending), the same order the stores return.
 * Timestamps are compared as strings: they are always `toISOString()` output (ADR-005).
 */
export function compareNewestFirst(a: HistoryRecord, b: HistoryRecord): number {
  const ta = historyTimeOf(a);
  const tb = historyTimeOf(b);
  if (ta !== tb) return ta < tb ? 1 : -1;
  const ia = historyIdOf(a);
  const ib = historyIdOf(b);
  return ia === ib ? 0 : ia < ib ? 1 : -1;
}

const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
const BIDI_MARKS = /[‎‏؜‪-‮⁦-⁩]/g;

/**
 * Search form of a text: lower case, Arabic diacritics and tatweel removed, alef forms
 * unified, alef maqsura read as yeh, direction marks dropped, spaces collapsed. Avoids
 * String.prototype.normalize, which Hermes builds may lack.
 */
export function normalizeSearchText(text: string): string {
  return text
    .replace(BIDI_MARKS, '')
    .replace(ARABIC_MARKS, '')
    .replace(/[آأإٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Minor units scaled to compare with an unsigned decimal string, exactly (BigInt). */
function compareMinorToDecimal(amountMinor: number, exponent: number, decimal: string): number {
  const [whole = '0', fraction = ''] = decimal.split('.');
  const scale = Math.max(exponent, fraction.length);
  const lhs = BigInt(amountMinor) * 10n ** BigInt(scale - exponent);
  const rhs = BigInt(whole + fraction.padEnd(scale, '0'));
  return lhs === rhs ? 0 : lhs < rhs ? -1 : 1;
}

function withinAmount(
  amountMinor: number,
  currency: CurrencyCode,
  filter: HistoryFilter,
  ctx: FilterContext,
): boolean {
  const exponent = ctx.exponentOf(currency);
  if (
    filter.minAmount !== null &&
    compareMinorToDecimal(amountMinor, exponent, filter.minAmount) < 0
  )
    return false;
  if (
    filter.maxAmount !== null &&
    compareMinorToDecimal(amountMinor, exponent, filter.maxAmount) > 0
  )
    return false;
  return true;
}

/**
 * FR-006 / S19: AND between facets, OR within a facet, an empty facet matches all.
 * Category and priority facets only match transactions that carry them: a transfer never
 * matches a category, and only expenses match a priority ("none" = expense without one).
 * A transfer matches a wallet facet through either wallet and an amount through its
 * source amount; its text is the note. Voided records are matched like any other.
 */
export function matchesHistoryFilter(
  item: HistoryRecord,
  filter: HistoryFilter,
  ctx: FilterContext,
): boolean {
  const date = historyDateOf(item);
  if (filter.from !== null && date < filter.from) return false;
  if (filter.to !== null && date > filter.to) return false;
  if (filter.types.length > 0 && !filter.types.includes(historyTypeOf(item))) return false;

  const query = normalizeSearchText(filter.text);
  if (item.type === 'transfer') {
    const t = item.transfer;
    if (filter.categoryIds.length > 0 || filter.priorities.length > 0) return false;
    if (
      filter.walletIds.length > 0 &&
      !filter.walletIds.includes(t.sourceWalletId) &&
      !filter.walletIds.includes(t.destinationWalletId)
    )
      return false;
    if (!withinAmount(t.sourceAmountMinor, t.sourceCurrency, filter, ctx)) return false;
    return query === '' || normalizeSearchText(t.note ?? '').includes(query);
  }

  const t = item.transaction;
  if (filter.walletIds.length > 0 && !filter.walletIds.includes(t.walletId)) return false;
  if (
    filter.categoryIds.length > 0 &&
    (t.categoryId === null || !filter.categoryIds.includes(t.categoryId))
  )
    return false;
  if (filter.priorities.length > 0) {
    if (t.kind !== 'expense' || !filter.priorities.includes(t.priority ?? 'none')) return false;
  }
  if (!withinAmount(t.amountMinor, t.currency, filter, ctx)) return false;
  if (query === '') return true;
  const label = t.categoryId === null ? null : ctx.categoryLabel(t.categoryId);
  return (
    normalizeSearchText(t.note ?? '').includes(query) ||
    (label !== null && normalizeSearchText(label).includes(query))
  );
}

const REPORTED_KINDS: ReadonlySet<string> = new Set(['income', 'expense']);

/**
 * ADR-002 reporting rule (DECISIONS.md 2026-11-03): a posted income or expense counts when
 * `inReports` is true and it affects the balance or balance-excluded entries are included.
 * A kind written by a newer app never counts (ADR-018); its cash stays in the balance.
 */
export function countsInReports(t: Transaction, options: ReportingOptions): boolean {
  return (
    REPORTED_KINDS.has(t.kind) &&
    t.status === 'posted' &&
    t.inReports &&
    (t.affectsBalance || options.includeBalanceExcluded)
  );
}

export interface CurrencyFlow {
  currency: CurrencyCode;
  incomeMinor: number;
  expenseMinor: number;
}

/**
 * S03 daily totals: income and expense per currency, never converted (ADR-006). Transfers
 * and voided entries do not count (blueprint S03); sorted by currency code.
 */
export function flowTotals(
  items: readonly HistoryRecord[],
  options: ReportingOptions = DEFAULT_REPORTING,
): CurrencyFlow[] {
  const byCurrency = new Map<CurrencyCode, CurrencyFlow>();
  for (const item of items) {
    if (item.type !== 'transaction' || !countsInReports(item.transaction, options)) continue;
    const t = item.transaction;
    const flow = byCurrency.get(t.currency) ?? {
      currency: t.currency,
      incomeMinor: 0,
      expenseMinor: 0,
    };
    if (t.kind === 'income') flow.incomeMinor = checkedAdd(flow.incomeMinor, t.amountMinor);
    else flow.expenseMinor = checkedAdd(flow.expenseMinor, t.amountMinor);
    byCurrency.set(t.currency, flow);
  }
  return [...byCurrency.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

export interface HistoryDay {
  date: LocalDate;
  items: HistoryRecord[];
  totals: CurrencyFlow[];
}

/**
 * Groups records that are already newest first into days. A date that shows up again
 * after another date (records entered in other time zones) joins its earlier group, so
 * each date appears once; days stay newest first.
 */
export function groupByDay(
  items: readonly HistoryRecord[],
  options: ReportingOptions = DEFAULT_REPORTING,
): HistoryDay[] {
  const days = new Map<LocalDate, HistoryRecord[]>();
  for (const item of items) {
    const date = historyDateOf(item);
    const list = days.get(date);
    if (list) list.push(item);
    else days.set(date, [item]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, dayItems]) => ({ date, items: dayItems, totals: flowTotals(dayItems, options) }));
}
