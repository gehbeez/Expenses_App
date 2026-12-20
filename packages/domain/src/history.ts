// S03/S19 history rules (FR-006, ADR-002). Pure functions shared with the dashboard and
// reports, so every screen counts and filters with the same predicates.
import type {
  CurrencyCode,
  HistoryFilter,
  HistoryFilterType,
  LocalDate,
  Priority,
  Refund,
  Transaction,
  Transfer,
  UtcTimestamp,
  Uuid,
  WalletCash,
} from '@expense-planner/contracts';
import { categoryLines } from './allocations.ts';
import { checkedAdd } from './money.ts';

/**
 * A refund row (ADR-025) carries the category and priority it counts under: the original's for
 * a linked refund, whose own record stores neither. Null when the original is not available.
 */
export interface HistoryRefund {
  type: 'refund';
  refund: Refund;
  categoryId: Uuid | null;
  priority: Priority | null;
  /**
   * EP-048: every category the refund counts under, when its original is split (D3); `categoryId`
   * is then the first of them. Absent otherwise.
   */
  categoryIds?: readonly Uuid[];
}

export type HistoryRecord =
  | { type: 'transaction'; transaction: Transaction }
  | { type: 'transfer'; transfer: Transfer }
  | HistoryRefund;

/** The stored record behind a history row. */
function recordOf(item: HistoryRecord): Transaction | Transfer | Refund {
  return item.type === 'transaction'
    ? item.transaction
    : item.type === 'transfer'
      ? item.transfer
      : item.refund;
}

/** What the filter needs that records do not hold. */
export interface FilterContext {
  /** ISO 4217 exponent of a currency (contracts `currencyInfo`). */
  exponentOf(currency: CurrencyCode): number;
  /** Name of a category as shown to the user, or null when unknown. */
  categoryLabel(categoryId: Uuid): string | null;
  /** EP-016: transactions linked to the filter's people (`withPerson`), when it names any. */
  personTransactions?: ReadonlySet<Uuid>;
  /** EP-039: incomes and expenses tagged with any of the filter's tags (`tagged`). */
  tagTransactions?: ReadonlySet<Uuid>;
  /** EP-039: incomes and expenses linked to any of the filter's events (`forEvent`). */
  eventTransactions?: ReadonlySet<Uuid>;
  /** EP-045: incomes and expenses at any of the filter's merchants (`atMerchant`, ADR-053). */
  merchantTransactions?: ReadonlySet<Uuid>;
  /** EP-059: incomes and expenses linked to any of the filter's assets (`forAsset`, ADR-029). */
  assetTransactions?: ReadonlySet<Uuid>;
  /** EP-040: expenses attributed to any of the filter's people (`attributedTo`). */
  forTransactions?: ReadonlySet<Uuid>;
  /** EP-040: every expense with a live attribution, for "Not attributed". */
  attributedTransactions?: ReadonlySet<Uuid>;
  /** EP-041: incomes and expenses paid with any of the filter's cards (`paidWith`). */
  cardTransactions?: ReadonlySet<Uuid>;
  /** EP-057: every transaction a debt names (`debtTransactionKinds`), for the Debt-related facet. */
  debtTransactions?: ReadonlySet<Uuid>;
}

/**
 * EP-057 (S21, D4): a record of a debt. A transaction a debt names (its financed purchase, a
 * charge, a payment's interest or charge income); a refund or return of one, or one taken off or
 * returned against a debt (ADR-048, ADR-049). A transfer never is.
 */
export function isDebtRelated(item: HistoryRecord, debtTransactions: ReadonlySet<Uuid>): boolean {
  if (item.type === 'transaction') return debtTransactions.has(item.transaction.id);
  if (item.type === 'refund') {
    const r = item.refund;
    if (r.againstDebtId !== undefined) return true;
    return r.originalTransactionId !== null && debtTransactions.has(r.originalTransactionId);
  }
  return false;
}

/**
 * EP-040 (D3, D5): the For facet matches expenses and refunds of expenses only. A refund follows
 * its original's people; an unlinked refund is Not attributed.
 */
function matchesFor(item: HistoryRecord, filter: HistoryFilter, ctx: FilterContext): boolean {
  let id: Uuid | null;
  if (item.type === 'transaction') {
    if (item.transaction.kind !== 'expense') return false;
    id = item.transaction.id;
  } else if (item.type === 'refund') {
    // ADR-049: an income return is never an expense, so it is never For anyone.
    if (item.refund.returnsIncome === true) return false;
    id = item.refund.originalTransactionId;
  } else return false;
  if (id !== null && filter.forPersonIds.length > 0 && (ctx.forTransactions?.has(id) ?? false)) {
    return true;
  }
  return (
    filter.forNotAttributed && (id === null || !(ctx.attributedTransactions?.has(id) ?? false))
  );
}

/**
 * EP-039 (ADR-045): whether a record carries one of a facet's links. Only incomes and expenses
 * carry tags and events; a linked refund follows its original's, an unlinked one has none.
 */
function linkedThrough(item: HistoryRecord, linked: ReadonlySet<Uuid> | undefined): boolean {
  if (!linked) return false;
  if (item.type === 'transaction') return linked.has(item.transaction.id);
  if (item.type === 'refund') {
    const original = item.refund.originalTransactionId;
    return original !== null && linked.has(original);
  }
  return false;
}

/**
 * EP-041: the cash a record moved into (`in`) or out of (`out`) one of `walletIds` (any wallet
 * when empty), in that wallet's currency, or null when it moved none that way. Expenses move cash
 * out of their wallet and incomes and refunds into it; a transfer moves cash out of its source and
 * into its destination. Voided, deleted and balance-excluded records move none (ADR-002), so the
 * rows a `walletCash` filter lists add up to the figure built from them.
 */
export function walletCashMinor(
  item: HistoryRecord,
  direction: WalletCash,
  walletIds: readonly Uuid[],
): number | null {
  const inWallets = (id: Uuid) => walletIds.length === 0 || walletIds.includes(id);
  if (item.type === 'transfer') {
    const t = item.transfer;
    if (t.status !== 'posted' || t.deletedAt !== null) return null;
    if (direction === 'out') return inWallets(t.sourceWalletId) ? t.sourceAmountMinor : null;
    return inWallets(t.destinationWalletId) ? t.destinationAmountMinor : null;
  }
  if (item.type === 'refund') {
    const r = item.refund;
    if (r.status !== 'posted' || r.deletedAt !== null || !r.affectsBalance) return null;
    // ADR-049: an income return is not spending, a payment or a refund of the card cycle
    // (PR #109): it counts in the balance only.
    if (r.returnsIncome === true) return null;
    return direction === 'in' && inWallets(r.walletId) ? r.amountMinor : null;
  }
  const t = item.transaction;
  if (t.status !== 'posted' || t.deletedAt !== null || !t.affectsBalance) return null;
  if (!inWallets(t.walletId)) return null;
  if (t.kind === 'expense') return direction === 'out' ? t.amountMinor : null;
  if (t.kind === 'income') return direction === 'in' ? t.amountMinor : null;
  return null;
}

/**
 * EP-041: the total cash the records moved that way, each record once; the S07 card cycle
 * figures, summed from the same rows their S03 drill-down lists.
 */
export function walletCashTotal(
  items: readonly HistoryRecord[],
  direction: WalletCash,
  walletIds: readonly Uuid[],
): number {
  const seen = new Set<Uuid>();
  let total = 0;
  for (const item of items) {
    const id = historyIdOf(item);
    if (seen.has(id)) continue;
    seen.add(id);
    total = checkedAdd(total, walletCashMinor(item, direction, walletIds) ?? 0);
  }
  return total;
}

/** ADR-002 reporting option (DECISIONS.md 2026-11-03): default include. */
export interface ReportingOptions {
  includeBalanceExcluded: boolean;
}

export const DEFAULT_REPORTING: ReportingOptions = Object.freeze({ includeBalanceExcluded: true });

export function historyIdOf(item: HistoryRecord): Uuid {
  return recordOf(item).id;
}

export function historyTimeOf(item: HistoryRecord): UtcTimestamp {
  return recordOf(item).occurredAt;
}

export function historyDateOf(item: HistoryRecord): LocalDate {
  return recordOf(item).occurredLocalDate;
}

export function historyTypeOf(item: HistoryRecord): HistoryFilterType {
  if (item.type === 'refund') return item.refund.returnsIncome === true ? 'incomeReturn' : 'refund';
  return item.type === 'transfer' ? 'transfer' : item.transaction.kind;
}

export function isVoided(item: HistoryRecord): boolean {
  return recordOf(item).status === 'void';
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
 * The currencies a record moves (EP-052): its own, or both sides of a transfer, so a
 * cross-currency transfer matches either. A refund matches by its wallet's currency.
 */
function historyCurrenciesOf(item: HistoryRecord): CurrencyCode[] {
  if (item.type === 'transfer')
    return [item.transfer.sourceCurrency, item.transfer.destinationCurrency];
  if (item.type === 'refund') return [item.refund.currency];
  return [item.transaction.currency];
}

/**
 * FR-006 / S19: AND between facets, OR within a facet, an empty facet matches all.
 * Category and priority facets only match transactions that carry them: a transfer never
 * matches a category, and only expenses match a priority ("none" = expense without one).
 * A transfer matches a wallet facet through either wallet and an amount through its
 * source amount; its text is the note. A refund matches by the category and priority it counts
 * under, and by its cash amount. Voided records are matched like any other.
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
  if (
    filter.currencies.length > 0 &&
    !historyCurrenciesOf(item).some((c) => filter.currencies.includes(c))
  ) {
    return false;
  }

  const query = normalizeSearchText(filter.text);
  // EP-016: only incomes and expenses are linked to a person.
  if (
    filter.personIds.length > 0 &&
    (item.type !== 'transaction' || !(ctx.personTransactions?.has(item.transaction.id) ?? false))
  ) {
    return false;
  }
  if (filter.tagIds.length > 0 && !linkedThrough(item, ctx.tagTransactions)) return false;
  if (filter.eventIds.length > 0 && !linkedThrough(item, ctx.eventTransactions)) return false;
  if (filter.merchantIds.length > 0 && !linkedThrough(item, ctx.merchantTransactions)) {
    return false;
  }
  // EP-059: a refund or return follows its original's asset, as with merchants.
  if (filter.assetIds.length > 0 && !linkedThrough(item, ctx.assetTransactions)) return false;
  if (
    (filter.forPersonIds.length > 0 || filter.forNotAttributed) &&
    !matchesFor(item, filter, ctx)
  ) {
    return false;
  }
  if (
    filter.cardIds.length > 0 &&
    (item.type !== 'transaction' || !(ctx.cardTransactions?.has(item.transaction.id) ?? false))
  ) {
    return false;
  }
  if (
    filter.walletCash !== null &&
    walletCashMinor(item, filter.walletCash, filter.walletIds) === null
  ) {
    return false;
  }
  if (filter.debtRelated && !isDebtRelated(item, ctx.debtTransactions ?? new Set())) return false;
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

  if (item.type === 'refund') {
    const r = item.refund;
    if (filter.walletIds.length > 0 && !filter.walletIds.includes(r.walletId)) return false;
    const refundCategories =
      item.categoryIds ?? (item.categoryId === null ? [] : [item.categoryId]);
    if (
      filter.categoryIds.length > 0 &&
      !refundCategories.some((id) => filter.categoryIds.includes(id))
    )
      return false;
    if (
      filter.priorities.length > 0 &&
      (r.returnsIncome === true || !filter.priorities.includes(item.priority ?? 'none'))
    ) {
      return false;
    }
    if (!withinAmount(r.amountMinor, r.currency, filter, ctx)) return false;
    if (query === '') return true;
    return (
      normalizeSearchText(r.note ?? '').includes(query) ||
      refundCategories.some((id) => labelMatches(ctx, id, query))
    );
  }

  const t = item.transaction;
  if (filter.walletIds.length > 0 && !filter.walletIds.includes(t.walletId)) return false;
  // A split matches when any of its lines does (ADR-022).
  const lines = categoryLines(t);
  if (
    filter.categoryIds.length > 0 &&
    !lines.some((l) => filter.categoryIds.includes(l.categoryId))
  )
    return false;
  if (filter.priorities.length > 0) {
    if (t.kind !== 'expense' || !filter.priorities.includes(t.priority ?? 'none')) return false;
  }
  if (!withinAmount(t.amountMinor, t.currency, filter, ctx)) return false;
  if (query === '') return true;
  return (
    normalizeSearchText(t.note ?? '').includes(query) ||
    lines.some((l) => labelMatches(ctx, l.categoryId, query)) ||
    (t.allocations ?? []).some((l) => normalizeSearchText(l.note ?? '').includes(query))
  );
}

function labelMatches(ctx: FilterContext, categoryId: Uuid, query: string): boolean {
  const label = ctx.categoryLabel(categoryId);
  return label !== null && normalizeSearchText(label).includes(query);
}

const REPORTED_KINDS: ReadonlySet<string> = new Set(['income', 'expense']);

/**
 * ADR-002 reporting rule (DECISIONS.md 2026-11-03): a posted income or expense counts when
 * `inReports` is true and it affects the balance or balance-excluded entries are included.
 * ADR-021: a purchase or charge financed by a debt (`financedByDebtId`) always counts, as its
 * repayments never do. A kind written by a newer app never counts (ADR-018); its cash stays in
 * the balance.
 */
export function countsInReports(t: Transaction, options: ReportingOptions): boolean {
  return (
    REPORTED_KINDS.has(t.kind) &&
    t.status === 'posted' &&
    t.inReports &&
    (t.affectsBalance || options.includeBalanceExcluded || t.financedByDebtId !== undefined)
  );
}

/**
 * The ADR-002 reporting rule, applied to the flags a refund copied from its original. ADR-048: a
 * refund off what is owed always counts, as its financed purchase does (ADR-021). ADR-049: an
 * income return is never an expense refund, so it never counts here; income figures count it.
 */
export function refundCountsInReports(r: Refund, options: ReportingOptions): boolean {
  return (
    r.returnsIncome !== true &&
    r.status === 'posted' &&
    r.deletedAt === null &&
    r.inReports &&
    (r.affectsBalance || options.includeBalanceExcluded || r.againstDebtId !== undefined)
  );
}

/**
 * ADR-049 and ADR-050: whether an income return counts in income figures. A return copies its
 * income's flags (ADR-050, P8), so it counts exactly when its income does under the ADR-002 rule;
 * a return of a charge on money lent always affects the balance.
 */
export function incomeReturnCountsInReports(r: Refund, options: ReportingOptions): boolean {
  return (
    r.returnsIncome === true &&
    r.status === 'posted' &&
    r.deletedAt === null &&
    r.inReports &&
    (r.affectsBalance || options.includeBalanceExcluded)
  );
}

export interface CurrencyFlow {
  currency: CurrencyCode;
  incomeMinor: number;
  /** Gross: refunds stay apart (ADR-025). */
  expenseMinor: number;
  /** Applied amounts, in the original's currency. */
  refundsMinor: number;
  /** ADR-049, ADR-050: income given back, in the income's currency; gross income stays apart. */
  incomeReturnsMinor: number;
}

/**
 * S03 daily totals: income, expense and refunds per currency, never converted (ADR-006).
 * Transfers and voided entries do not count (blueprint S03); sorted by currency code.
 */
export function flowTotals(
  items: readonly HistoryRecord[],
  options: ReportingOptions = DEFAULT_REPORTING,
): CurrencyFlow[] {
  const byCurrency = new Map<CurrencyCode, CurrencyFlow>();
  const flowOf = (currency: CurrencyCode): CurrencyFlow =>
    byCurrency.get(currency) ?? {
      currency,
      incomeMinor: 0,
      expenseMinor: 0,
      refundsMinor: 0,
      incomeReturnsMinor: 0,
    };
  for (const item of items) {
    if (item.type === 'refund' && item.refund.returnsIncome === true) {
      const r = item.refund;
      // The same rule as `incomeReturnLines`: posted, in reports, with its category known.
      if (item.categoryId === null || !incomeReturnCountsInReports(r, options)) continue;
      // In the income's currency, as income counts (ADR-050; the same for a charge return).
      const flow = flowOf(r.appliedCurrency);
      flow.incomeReturnsMinor = checkedAdd(flow.incomeReturnsMinor, r.appliedAmountMinor);
      byCurrency.set(r.appliedCurrency, flow);
      continue;
    }
    if (item.type === 'refund') {
      const r = item.refund;
      if (item.categoryId === null || !refundCountsInReports(r, options)) continue;
      const flow = flowOf(r.appliedCurrency);
      flow.refundsMinor = checkedAdd(flow.refundsMinor, r.appliedAmountMinor);
      byCurrency.set(r.appliedCurrency, flow);
      continue;
    }
    if (item.type !== 'transaction' || !countsInReports(item.transaction, options)) continue;
    const t = item.transaction;
    const flow = flowOf(t.currency);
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
