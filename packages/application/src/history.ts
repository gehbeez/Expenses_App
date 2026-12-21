// S03 transaction history and S19 search and filters (EP-011, FR-006).
import {
  EMPTY_HISTORY_FILTER,
  HistoryFilterSchema,
  currencyInfo,
  isEmptyHistoryFilter,
  type CategoryKind,
  type CurrencyCode,
  type HistoryFilter,
  type HistoryFilterType,
  type LocalDate,
  type Transaction,
  type Uuid,
} from '@expense-planner/contracts';
import {
  DEFAULT_REPORTING,
  attributionOf,
  checkedAdd,
  debtTransactionKinds,
  divideByAttribution,
  compareNewestFirst,
  expandCategoryIds,
  matchingAmount,
  groupByDay,
  historyDateOf,
  historyIdOf,
  historyTimeOf,
  matchesHistoryFilter,
  type CurrencyFlow,
  type FilterContext,
  type HistoryRecord,
  type HistoryRefund,
  type Period,
  type ReportingOptions,
} from '@expense-planner/domain';
import { loadShares } from './attribution.ts';
import { incomeReturnLinesOf } from './refunds.ts';
import type { OpenProfile } from './onboarding.ts';
import type { OccurredRangePort, PagePort } from './ports.ts';
import { reportSettings } from './settings.ts';
import { categoryOptionOf, categoryOptionsInTreeOrder, type DetailRef } from './transactions.ts';

export const HISTORY_PAGE_SIZE = 50;
const CHUNK = 100;
/** Widest UTC offsets in use (−12:00 to +14:00): local dates are mapped to UTC with margin. */
const BEFORE_MS = 14 * 3_600_000;
const AFTER_MS = 12 * 3_600_000;

export interface HistoryPage {
  items: HistoryRecord[];
  rows: HistoryRow[];
  /** Pass to the next call; null when nothing older matches. */
  next: string | null;
  /** The S16 setting for balance-excluded entries in the day totals (EP-024). */
  reporting: ReportingOptions;
}

/** A history row with the names S03 shows; `ref` opens S05. */
export interface HistoryRow {
  record: HistoryRecord;
  ref: DetailRef;
  /** The wallet, or a transfer's source wallet. */
  walletName: string;
  destinationName: string | null;
  categoryName: string | null;
  /** The fee expense of a transfer (ADR-003). */
  isFee: boolean;
  /**
   * EP-048: a split income or expense, with its number of lines; `categoryName` is then the first
   * line's. Absent when not split.
   */
  split?: { lineCount: number };
  /**
   * EP-048 (D9): with a category filter on, the part of a split that falls in the chosen
   * categories, shown beside the full payment. Absent otherwise.
   */
  matchingMinor?: number;
  /**
   * EP-039 (PR B): the event of an income or expense, or of a refund's original (ADR-045, D3),
   * shown as a mark on S03. Absent when there is none.
   */
  eventName?: string;
  /**
   * EP-040 (Batch 11 PR B): who an expense is for, or a refund's original, in share order, with
   * the person marked "This is me" flagged; and whether its amounts need review (D7). Absent when
   * nobody is chosen.
   */
  forPeople?: { name: string; isSelf: boolean }[];
  forNeedsReview?: boolean;
  /** EP-040: with a For filter on, the chosen people's part of the row, beside the full amount. */
  forMatchingMinor?: number;
  /** EP-041: the card an income or expense was paid with (its label). */
  cardName?: string;
  /** EP-017: the expense, or its purchase, has a receipt. */
  hasReceipt?: true;
  /** EP-017: the expense is one payment of a purchase paid from several wallets. */
  inPurchase?: true;
}

export interface HistoryDayView {
  date: LocalDate;
  rows: HistoryRow[];
  totals: CurrencyFlow[];
}

/** UTC bounds that surely contain every record of the local date range (ADR-005). */
export function utcBoundsOf(
  from: LocalDate | null,
  to: LocalDate | null,
): Pick<OccurredRangePort, 'fromAt' | 'toAt'> {
  const at = (date: LocalDate, offsetMs: number) =>
    new Date(Date.parse(`${date}T00:00:00.000Z`) + offsetMs).toISOString();
  return {
    fromAt: from === null ? null : at(from, -BEFORE_MS),
    toAt: to === null ? null : at(to, 86_400_000 - 1 + AFTER_MS),
  };
}

/** Transactions that may fall in the local dates of `period`; the domain applies the exact dates. */
export async function transactionsInPeriod(
  { session }: OpenProfile,
  period: Period,
): Promise<Transaction[]> {
  const all: Transaction[] = [];
  let after: string | null = null;
  do {
    const page: PagePort<Transaction> = await session.transactions.listByOccurred({
      ...utcBoundsOf(period.from, period.to),
      after,
      limit: 500,
    });
    all.push(...page.items);
    after = page.next;
  } while (after !== null);
  return all;
}

function cursorOf(item: HistoryRecord): string {
  return `${historyTimeOf(item)}|${historyIdOf(item)}`;
}

/** The types an expense figure drills down to: net figures include their refunds (ADR-025). */
export function expenseHistoryTypes(refundsMinor: number): HistoryFilterType[] {
  return refundsMinor > 0 ? ['expense', 'refund'] : ['expense'];
}

/** The types an income figure drills down to: net income includes its returns (ADR-049, P4). */
export function incomeHistoryTypes(incomeReturnsMinor: number): HistoryFilterType[] {
  return incomeReturnsMinor > 0 ? ['income', 'incomeReturn'] : ['income'];
}

/** Refund rows newest first, with the category and priority each counts under. */
async function refundRecords({ session }: OpenProfile): Promise<HistoryRefund[]> {
  const refunds = await session.refunds.list();
  const ids = [...new Set(refunds.flatMap((r) => r.originalTransactionId ?? []))];
  const originals = new Map(
    (await Promise.all(ids.map((id) => session.transactions.get(id)))).flatMap((t) =>
      t ? [[t.id, t] as const] : [],
    ),
  );
  // ADR-049: an income return counts under its payments' charge income categories.
  const returnLines = new Map<Uuid, Uuid[]>();
  for (const line of await incomeReturnLinesOf({ session }, refunds)) {
    returnLines.set(line.refundId, [...(returnLines.get(line.refundId) ?? []), line.categoryId]);
  }
  return refunds
    .map((refund): HistoryRefund => {
      if (refund.returnsIncome === true) {
        const categories = [...new Set(returnLines.get(refund.id) ?? [])];
        return {
          type: 'refund',
          refund,
          categoryId: categories[0] ?? null,
          priority: null,
          ...(categories.length > 1 ? { categoryIds: categories } : {}),
        };
      }
      const original =
        refund.originalTransactionId === null ? null : originals.get(refund.originalTransactionId);
      // D3: a refund of a split expense counts under every line's category.
      const split = original?.allocations?.map((l) => l.categoryId);
      return {
        type: 'refund',
        refund,
        categoryId:
          refund.originalTransactionId === null
            ? refund.categoryId
            : (split?.[0] ?? original?.categoryId ?? null),
        priority: original?.priority ?? null,
        ...(split === undefined ? {} : { categoryIds: split }),
      };
    })
    .sort(compareNewestFirst);
}

/** One page of already loaded refund rows, with the store's range and cursor meaning. */
function refundPage(
  records: readonly HistoryRefund[],
  r: OccurredRangePort,
): PagePort<HistoryRecord> {
  const [afterAt, afterId] = r.after?.split('|') ?? [];
  const matching = records.filter((item) => {
    const at = historyTimeOf(item);
    if (r.fromAt != null && at < r.fromAt) return false;
    if (r.toAt != null && at > r.toAt) return false;
    if (afterAt === undefined) return true;
    return at < afterAt || (at === afterAt && historyIdOf(item) < (afterId ?? ''));
  });
  const limit = r.limit ?? CHUNK;
  const items = matching.slice(0, limit);
  const last = items.at(-1);
  return { items, next: matching.length > limit && last ? cursorOf(last) : null };
}

/** One newest-first stream read in chunks from the store. */
class Stream {
  private buffer: HistoryRecord[] = [];
  private next: string | null;
  private done = false;

  constructor(
    private readonly read: (range: OccurredRangePort) => Promise<PagePort<HistoryRecord>>,
    private readonly range: OccurredRangePort,
    after: string | null,
  ) {
    this.next = after;
  }

  async peek(): Promise<HistoryRecord | null> {
    while (this.buffer.length === 0 && !this.done) {
      const page = await this.read({ ...this.range, after: this.next, limit: CHUNK });
      this.buffer = page.items;
      this.next = page.next;
      if (page.next === null) this.done = true;
    }
    return this.buffer[0] ?? null;
  }

  take(): void {
    this.buffer.shift();
  }
}

/** EP-039: the transactions linked to any of `targets` by `linkType` (the S19 tag and event facets). */
export async function linkedTransactions(
  session: OpenProfile['session'],
  targets: readonly Uuid[],
  linkType: 'tagged' | 'forEvent' | 'atMerchant' | 'forAsset',
): Promise<Set<Uuid>> {
  const ids = new Set<Uuid>();
  for (const target of targets) {
    for (const link of await session.links.listByTarget(target)) {
      if (link.linkType === linkType && link.sourceType === 'transaction') ids.add(link.sourceId);
    }
  }
  return ids;
}

/**
 * EP-040 and EP-041: the For and Card facets' transactions. Read only when the filter uses them.
 * "Not attributed" needs every attributed expense, so it reads the links of every person.
 */
export async function attributionContext(
  session: OpenProfile['session'],
  filter: Pick<HistoryFilter, 'forPersonIds' | 'forNotAttributed' | 'cardIds'>,
): Promise<Pick<FilterContext, 'forTransactions' | 'attributedTransactions' | 'cardTransactions'>> {
  const ctx: Pick<
    FilterContext,
    'forTransactions' | 'attributedTransactions' | 'cardTransactions'
  > = {};
  if (filter.forPersonIds.length > 0) {
    const ids = new Set<Uuid>();
    for (const personId of filter.forPersonIds) {
      for (const link of await session.links.listByTarget(personId)) {
        if (link.linkType === 'attributedTo' && link.sourceType === 'transaction') {
          ids.add(link.sourceId);
        }
      }
    }
    ctx.forTransactions = ids;
  }
  if (filter.forNotAttributed) {
    const ids = new Set<Uuid>();
    for (const person of await session.people.list()) {
      for (const link of await session.links.listByTarget(person.id)) {
        if (link.linkType === 'attributedTo' && link.sourceType === 'transaction') {
          ids.add(link.sourceId);
        }
      }
    }
    ctx.attributedTransactions = ids;
  }
  if (filter.cardIds.length > 0) {
    const ids = new Set<Uuid>();
    for (const cardId of filter.cardIds) {
      for (const link of await session.links.listByTarget(cardId)) {
        if (link.linkType === 'paidWith' && link.sourceType === 'transaction')
          ids.add(link.sourceId);
      }
    }
    ctx.cardTransactions = ids;
  }
  return ctx;
}

/** EP-057: every transaction a debt names, for the Debt-related facet. */
async function debtTransactionIdsOf(session: OpenProfile['session']): Promise<Set<Uuid>> {
  const [debts, settlements] = await Promise.all([
    session.debts.list(),
    session.debts.listSettlements(),
  ]);
  return new Set(debtTransactionKinds(debts, settlements).keys());
}

/** EP-039: each linked transaction's event name, from the events that are not deleted. */
async function eventNamesOf(session: OpenProfile['session']): Promise<Map<Uuid, string>> {
  const names = new Map<Uuid, string>();
  for (const event of await session.events.list()) {
    for (const link of await session.links.listByTarget(event.id)) {
      if (link.linkType === 'forEvent' && link.sourceType === 'transaction') {
        names.set(link.sourceId, event.name);
      }
    }
  }
  return names;
}

/**
 * S03: one page of history, newest first, transactions and transfers merged, filtered with
 * the S19 predicates (domain `matchesHistoryFilter`). A page holds at least
 * HISTORY_PAGE_SIZE matches and always ends with a whole day, so day totals are complete.
 * Read-only: filtering never writes (S19 acceptance).
 */
export async function transactionHistory(
  open: OpenProfile,
  filter: HistoryFilter,
  after: string | null = null,
  pageSize = HISTORY_PAGE_SIZE,
): Promise<HistoryPage> {
  const { session, profile } = open;
  const allCategories = await session.categories.list({ includeArchived: true });
  const categories = new Map(allCategories.map((c) => [c.id, c]));
  // ADR-017: a main category in the filter includes its subcategories; labels are
  // "Main › Sub", so a search for the main category's name finds its subcategories too.
  filter = { ...filter, categoryIds: expandCategoryIds(filter.categoryIds, allCategories) };
  const filtered = new Set(filter.categoryIds);
  const personTransactions = new Set<Uuid>();
  for (const personId of filter.personIds) {
    for (const link of await session.links.listByTarget(personId)) {
      if (link.linkType === 'withPerson') personTransactions.add(link.sourceId);
    }
  }
  const ctx: FilterContext = {
    personTransactions,
    ...(await attributionContext(session, filter)),
    ...(filter.debtRelated ? { debtTransactions: await debtTransactionIdsOf(session) } : {}),
    tagTransactions: await linkedTransactions(session, filter.tagIds, 'tagged'),
    eventTransactions: await linkedTransactions(session, filter.eventIds, 'forEvent'),
    merchantTransactions: await linkedTransactions(session, filter.merchantIds, 'atMerchant'),
    assetTransactions: await linkedTransactions(session, filter.assetIds, 'forAsset'),
    exponentOf: (currency) => currencyInfo(currency).exponent,
    categoryLabel: (id) => {
      const category = categories.get(id);
      return category ? categoryOptionOf(category, categories, profile.locale).fullName : null;
    },
  };
  const walletNames = new Map(
    [
      ...(await session.wallets.list({ includeArchived: true })),
      ...(await session.wallets.listDeleted()),
    ].map((w) => [w.id, w.name]),
  );
  const eventNames = await eventNamesOf(session);
  const eventOf = (transactionId: Uuid | null) => {
    const name = transactionId === null ? undefined : eventNames.get(transactionId);
    return name === undefined ? {} : { eventName: name };
  };
  // EP-040, EP-041: who each expense is for and the card it was paid with, read once per page.
  const shares = await loadShares(session);
  const people = new Map((await session.people.list()).map((p) => [p.id, p.name]));
  const selfId = await session.household.selfPersonId();
  const cardNames = new Map<Uuid, string>();
  for (const card of await session.cards.list()) {
    const label = card.last4 ? `${card.nickname} ··${card.last4}` : card.nickname;
    for (const link of await session.links.listByTarget(card.id)) {
      if (link.linkType === 'paidWith' && link.deletedAt === null)
        cardNames.set(link.sourceId, label);
    }
  }
  // EP-017: receipts by what they describe, read once per page.
  const receiptSubjects = new Set(
    (await session.receipts.list()).map((r) => r.transactionId ?? r.groupId),
  );
  const chosenFor = new Set(filter.forPersonIds);
  const forOf = async (
    originalId: Uuid | null,
    figureMinor: number,
  ): Promise<Pick<HistoryRow, 'forPeople' | 'forNeedsReview' | 'forMatchingMinor'>> => {
    const own = originalId === null ? undefined : shares.get(originalId);
    if (originalId === null || !own || own.length === 0) return {};
    const original = await session.transactions.get(originalId);
    if (!original) return {};
    const attribution = attributionOf(original.amountMinor, own);
    const result: Pick<HistoryRow, 'forPeople' | 'forNeedsReview' | 'forMatchingMinor'> = {
      forPeople: own.map((x) => ({
        name: people.get(x.personId) ?? '',
        isSelf: x.personId === selfId,
      })),
      ...(attribution.status === 'needsReview' ? { forNeedsReview: true } : {}),
    };
    if (chosenFor.size > 0) {
      const divided = divideByAttribution(figureMinor, attribution);
      let part = 0;
      for (const [personId, minor] of divided.byPerson) {
        if (chosenFor.has(personId)) part = checkedAdd(part, minor);
      }
      result.forMatchingMinor = part;
    }
    return result;
  };
  const rowOf = async (record: HistoryRecord): Promise<HistoryRow> => {
    if (record.type === 'refund') {
      return {
        record,
        ref: { type: 'refund', id: record.refund.id },
        walletName: walletNames.get(record.refund.walletId) ?? '',
        destinationName: null,
        categoryName: record.categoryId === null ? null : ctx.categoryLabel(record.categoryId),
        isFee: false,
        ...eventOf(record.refund.originalTransactionId),
        ...(await forOf(record.refund.originalTransactionId, record.refund.amountMinor)),
      };
    }
    if (record.type === 'transfer') {
      const t = record.transfer;
      return {
        record,
        ref: { type: 'transfer', id: t.id },
        walletName: walletNames.get(t.sourceWalletId) ?? '',
        destinationName: walletNames.get(t.destinationWalletId) ?? '',
        categoryName: null,
        isFee: false,
      };
    }
    const t = record.transaction;
    const first = t.allocations?.[0]?.categoryId ?? t.categoryId;
    return {
      record,
      ref: { type: 'transaction', id: t.id },
      walletName: walletNames.get(t.walletId) ?? '',
      destinationName: null,
      categoryName: first === null ? null : ctx.categoryLabel(first),
      isFee: t.transferId !== null,
      ...eventOf(t.id),
      ...(t.kind === 'expense' && t.transferId === null ? await forOf(t.id, t.amountMinor) : {}),
      ...(cardNames.has(t.id) ? { cardName: cardNames.get(t.id) ?? '' } : {}),
      ...(receiptSubjects.has(t.groupId ?? t.id) ? { hasReceipt: true as const } : {}),
      ...(t.groupId === undefined ? {} : { inPurchase: true as const }),
      ...(t.allocations === undefined
        ? {}
        : {
            split: { lineCount: t.allocations.length },
            ...(filtered.size === 0 ? {} : { matchingMinor: matchingAmount(t, filtered) }),
          }),
    };
  };
  const { reporting } = await reportSettings(session);
  const done = async (items: HistoryRecord[], next: string | null): Promise<HistoryPage> => ({
    items,
    rows: await Promise.all(items.map(rowOf)),
    next,
    reporting,
  });
  const range = utcBoundsOf(filter.from, filter.to);
  const repo = session.transactions;
  const wantTransfers = filter.types.length === 0 || filter.types.includes('transfer');
  const wantTransactions =
    filter.types.length === 0 || filter.types.some((t) => t === 'income' || t === 'expense');
  const wantRefunds =
    filter.types.length === 0 ||
    filter.types.includes('refund') ||
    filter.types.includes('incomeReturn');
  const streams: Stream[] = [];
  if (wantTransactions) {
    streams.push(
      new Stream(
        async (r) => {
          const page = await repo.listByOccurred(r);
          return {
            next: page.next,
            items: page.items.map((transaction) => ({ type: 'transaction', transaction })),
          };
        },
        range,
        after,
      ),
    );
  }
  if (wantTransfers) {
    streams.push(
      new Stream(
        async (r) => {
          const page = await repo.listTransfersByOccurred(r);
          return {
            next: page.next,
            items: page.items.map((transfer) => ({ type: 'transfer', transfer })),
          };
        },
        range,
        after,
      ),
    );
  }

  if (wantRefunds) {
    const records = await refundRecords(open);
    streams.push(new Stream((r) => Promise.resolve(refundPage(records, r)), range, after));
  }

  const items: HistoryRecord[] = [];
  let lastDate: LocalDate | null = null;
  for (;;) {
    let newest: { stream: Stream; item: HistoryRecord } | null = null;
    for (const stream of streams) {
      const item = await stream.peek();
      if (item !== null && (newest === null || compareNewestFirst(item, newest.item) < 0)) {
        newest = { stream, item };
      }
    }
    if (newest === null) return done(items, null);
    if (!matchesHistoryFilter(newest.item, filter, ctx)) {
      newest.stream.take();
      continue;
    }
    const date = historyDateOf(newest.item);
    // Full page: stop before the first match of an older day; it starts the next page.
    if (items.length >= pageSize && date !== lastDate) {
      const last = items.at(-1);
      return done(items, last ? cursorOf(last) : null);
    }
    newest.stream.take();
    items.push(newest.item);
    lastDate = date;
  }
}

/** Day groups over all loaded pages, with S03 daily income and expense totals. */
export function historyDays(pages: readonly HistoryPage[]): HistoryDayView[] {
  const rows = new Map(pages.flatMap((p) => p.rows).map((r) => [r.ref.id, r]));
  return groupByDay(
    pages.flatMap((p) => p.items),
    pages[0]?.reporting ?? DEFAULT_REPORTING,
  ).map((day) => ({
    date: day.date,
    totals: day.totals,
    rows: day.items.map((item) => rows.get(historyIdOf(item)) as HistoryRow),
  }));
}

export interface FilterOption {
  id: Uuid;
  name: string;
}

export interface HistoryFilterOptions {
  wallets: FilterOption[];
  /** Currencies of the wallets, base currency first (EP-052). */
  currencies: CurrencyCode[];
  categories: Record<CategoryKind, FilterOption[]>;
  /** EP-016: people, archived ones included, by name. Empty until a person exists. */
  people: FilterOption[];
  /** EP-039: tags, by name. Empty until a tag exists. */
  tags: FilterOption[];
  /** EP-039: events, archived ones included, latest start first. Empty until an event exists. */
  events: FilterOption[];
  /** EP-041: cards, archived ones included, as "Name ··1234". Empty until a card exists. */
  cards: FilterOption[];
  /** EP-045: merchants, by name. Empty until a merchant exists. */
  merchants: FilterOption[];
  /** EP-059: live assets, sold or closed included, by name. Empty until an asset exists. */
  assets: FilterOption[];
  /** EP-040 (D2): the person marked "This is me", for the For facet's "Me". */
  selfPersonId: Uuid | null;
}

/** S19 choices: wallets (archived included) and categories in list order. */
export async function historyFilterOptions({
  session,
  profile,
}: OpenProfile): Promise<HistoryFilterOptions> {
  const wallets = await session.wallets.list({ includeArchived: true });
  const categories = await session.categories.list({ includeArchived: true });
  const people = await session.people.list();
  const of = (kind: CategoryKind) =>
    categoryOptionsInTreeOrder(categories, kind, profile.locale).map((o) => ({
      id: o.category.id,
      name: o.fullName,
    }));
  return {
    wallets: wallets.map((w) => ({ id: w.id, name: w.name })),
    currencies: [...new Set(wallets.map((w) => w.currency))].sort((a, b) =>
      a === profile.baseCurrency ? -1 : b === profile.baseCurrency ? 1 : a < b ? -1 : 1,
    ),
    categories: { expense: of('expense'), income: of('income') },
    people: people.map((p) => ({ id: p.id, name: p.name })),
    tags: (await session.tags.list()).map((t) => ({ id: t.id, name: t.name })),
    events: (await session.events.list()).map((e) => ({ id: e.id, name: e.name })),
    cards: (await session.cards.list()).map((c) => ({
      id: c.id,
      name: c.last4 ? `${c.nickname} ··${c.last4}` : c.nickname,
    })),
    merchants: (await session.merchants.list()).map((m) => ({ id: m.id, name: m.name })),
    assets: (await session.assets.list())
      .filter((a) => a.status === 'posted' && a.deletedAt === null)
      .map((a) => ({ id: a.id, name: a.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    selfPersonId: await session.household.selfPersonId(),
  };
}

// Filters in links (web query string, mobile route params), so a filtered S03 can be
// opened from other screens and survives a reload.
const LIST_PARAMS = {
  type: 'types',
  wallet: 'walletIds',
  category: 'categoryIds',
  priority: 'priorities',
  currency: 'currencies',
  person: 'personIds',
  tag: 'tagIds',
  event: 'eventIds',
  /** EP-040: S19 "For" people, and EP-041: cards. */
  for: 'forPersonIds',
  card: 'cardIds',
  /** EP-045: merchants. */
  merchant: 'merchantIds',
  /** EP-059: assets (S23 drill-downs). */
  asset: 'assetIds',
} as const;
const VALUE_PARAMS = {
  q: 'text',
  from: 'from',
  to: 'to',
  min: 'minAmount',
  max: 'maxAmount',
} as const;

export function historyFilterToParams(filter: HistoryFilter): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [param, key] of Object.entries(VALUE_PARAMS)) {
    const value = filter[key];
    if (value !== null && value.trim() !== '') params[param] = value;
  }
  for (const [param, key] of Object.entries(LIST_PARAMS)) {
    if (filter[key].length > 0) params[param] = filter[key].join(',');
  }
  // EP-040 (D3): "For: Not attributed".
  if (filter.forNotAttributed) params.forNone = '1';
  // EP-041: S07 card cycle drill-downs, money into or out of the wallet.
  if (filter.walletCash !== null) params.cash = filter.walletCash;
  // EP-057: the S21 drill-down to debt-related records.
  if (filter.debtRelated) params.debt = '1';
  return params;
}

/**
 * Reads a filter from link parameters. Invalid parts are dropped one at a time (a link
 * with a bad date still applies its other filters); never throws.
 */
export function historyFilterFromParams(
  params: Readonly<Record<string, string | string[] | undefined>>,
): HistoryFilter {
  const raw: Record<string, unknown> = {};
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  for (const [param, key] of Object.entries(VALUE_PARAMS)) {
    const value = first(params[param]);
    if (value !== undefined && value !== '') raw[key] = value;
  }
  for (const [param, key] of Object.entries(LIST_PARAMS)) {
    const value = first(params[param]);
    if (value) raw[key] = [...new Set(value.split(',').filter((v) => v !== ''))];
  }
  if (first(params.forNone) === '1') raw.forNotAttributed = true;
  const cash = first(params.cash);
  if (cash !== undefined && cash !== '') raw.walletCash = cash;
  if (first(params.debt) === '1') raw.debtRelated = true;
  for (;;) {
    const result = HistoryFilterSchema.safeParse(raw);
    if (result.success) return result.data;
    const bad = result.error.issues[0]?.path[0];
    if (typeof bad !== 'string' || !(bad in raw)) return EMPTY_HISTORY_FILTER;
    delete raw[bad];
  }
}

export { EMPTY_HISTORY_FILTER, isEmptyHistoryFilter };

/**
 * EP-052: the S03 filter a summarizing figure drills down to: its period, its currency (D5)
 * and its own facets, so the list reconciles with the figure (INV-D12).
 */
export function drillDownFilter(
  period: { from: LocalDate; to: LocalDate },
  currency: CurrencyCode,
  facets: Partial<HistoryFilter> = {},
): HistoryFilter {
  return {
    ...EMPTY_HISTORY_FILTER,
    from: period.from,
    to: period.to,
    currencies: [currency],
    ...facets,
  };
}
