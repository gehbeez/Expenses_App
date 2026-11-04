// S03 transaction history and S19 search and filters (EP-011, FR-006).
import {
  EMPTY_HISTORY_FILTER,
  HistoryFilterSchema,
  currencyInfo,
  isEmptyHistoryFilter,
  type Category,
  type HistoryFilter,
  type LocalDate,
  type Uuid,
} from '@expense-planner/contracts';
import {
  DEFAULT_REPORTING,
  compareNewestFirst,
  groupByDay,
  historyDateOf,
  historyIdOf,
  historyTimeOf,
  matchesHistoryFilter,
  type FilterContext,
  type HistoryDay,
  type HistoryRecord,
} from '@expense-planner/domain';
import type { OpenProfile } from './onboarding.ts';
import type { OccurredRangePort, PagePort } from './ports.ts';

export const HISTORY_PAGE_SIZE = 50;
const CHUNK = 100;
/** Widest UTC offsets in use (−12:00 to +14:00): local dates are mapped to UTC with margin. */
const BEFORE_MS = 14 * 3_600_000;
const AFTER_MS = 12 * 3_600_000;

export interface HistoryPage {
  items: HistoryRecord[];
  /** Pass to the next call; null when nothing older matches. */
  next: string | null;
}

/** Shows a category as the user sees it (seed label or the user's name for it). */
export type CategoryLabel = (category: Category) => string;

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

function cursorOf(item: HistoryRecord): string {
  return `${historyTimeOf(item)}|${historyIdOf(item)}`;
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

/**
 * S03: one page of history, newest first, transactions and transfers merged, filtered with
 * the S19 predicates (domain `matchesHistoryFilter`). A page holds at least
 * HISTORY_PAGE_SIZE matches and always ends with a whole day, so day totals are complete.
 * Read-only: filtering never writes (S19 acceptance).
 */
export async function transactionHistory(
  { session }: OpenProfile,
  filter: HistoryFilter,
  labelOf: CategoryLabel,
  after: string | null = null,
  pageSize = HISTORY_PAGE_SIZE,
): Promise<HistoryPage> {
  const categories = new Map(
    (await session.categories.list({ includeArchived: true })).map((c) => [c.id, c]),
  );
  const ctx: FilterContext = {
    exponentOf: (currency) => currencyInfo(currency).exponent,
    categoryLabel: (id) => {
      const category = categories.get(id);
      return category ? labelOf(category) : null;
    },
  };
  const range = utcBoundsOf(filter.from, filter.to);
  const repo = session.transactions;
  const wantTransfers = filter.types.length === 0 || filter.types.includes('transfer');
  const wantTransactions = filter.types.some((t) => t !== 'transfer') || filter.types.length === 0;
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
    if (newest === null) return { items, next: null };
    if (!matchesHistoryFilter(newest.item, filter, ctx)) {
      newest.stream.take();
      continue;
    }
    const date = historyDateOf(newest.item);
    // Full page: stop before the first match of an older day; it starts the next page.
    if (items.length >= pageSize && date !== lastDate) {
      const last = items.at(-1);
      return { items, next: last ? cursorOf(last) : null };
    }
    newest.stream.take();
    items.push(newest.item);
    lastDate = date;
  }
}

/** Day groups over all loaded pages, with S03 daily income and expense totals. */
export function historyDays(pages: readonly HistoryPage[]): HistoryDay[] {
  return groupByDay(
    pages.flatMap((p) => p.items),
    DEFAULT_REPORTING,
  );
}

/** The record's id for keys and its S05 route parameters. */
export function historyRouteOf(item: HistoryRecord): {
  type: 'transaction' | 'transfer';
  id: Uuid;
} {
  return { type: item.type, id: historyIdOf(item) };
}

// Filters in links (web query string, mobile route params), so a filtered S03 can be
// opened from other screens and survives a reload.
const LIST_PARAMS = {
  type: 'types',
  wallet: 'walletIds',
  category: 'categoryIds',
  priority: 'priorities',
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
  for (;;) {
    const result = HistoryFilterSchema.safeParse(raw);
    if (result.success) return result.data;
    const bad = result.error.issues[0]?.path[0];
    if (typeof bad !== 'string' || !(bad in raw)) return EMPTY_HISTORY_FILTER;
    delete raw[bad];
  }
}

export { EMPTY_HISTORY_FILTER, isEmptyHistoryFilter };
