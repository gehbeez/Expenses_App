'use client';

import {
  historyDays,
  historyFilterFromParams,
  historyFilterOptions,
  historyFilterToParams,
  isEmptyHistoryFilter,
  transactionHistory,
  type HistoryDayView,
  type HistoryRow,
} from '@expense-planner/application';
import type { HistoryFilter, Money } from '@expense-planner/contracts';
import {
  categoryIconName,
  formatAmount,
  formatDayHeading,
  formatTime,
  historyChips,
  toIsolatedText,
  type CategoryLook,
  personDisplayName,
} from '@expense-planner/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { screenHref, useScreenParams } from '../navigation/screenParams.ts';
import { useEffect, useMemo, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Icon } from '../components/Icon.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { EmptyState, TransactionListItem } from '../components/premium.tsx';
import { Sheet } from '../components/selectors.tsx';
import { PhotoMark, usePhotoCounts } from '../photos/Photos.tsx';
import { ConflictBanner, useConflictedIds } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { detailHref, editorHref } from '../transactions/parts.ts';
import { FilterSheet } from './FilterSheet.tsx';
import { ScreenError } from '../components/ScreenError.tsx';

export const HISTORY_PATH = screenHref('history', {});

/** S03 with a filter (EP-107: in the fragment, ADR-046). */
export function historyHref(filter: HistoryFilter): string {
  return screenHref('history', historyFilterToParams(filter));
}

/**
 * S03 transaction history (EP-011): newest first, grouped by day with each day's income and
 * expenses, paged with "Load more". The filters live in the address (S19), so a filtered
 * history can be linked and survives a reload. Reading never writes.
 */
export function HistoryScreen() {
  const params = useScreenParams('history');
  const query = new URLSearchParams(params).toString();
  const filter = useMemo(
    () => historyFilterFromParams(Object.fromEntries(new URLSearchParams(query))),
    [query],
  );
  const { active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [text, setText] = useState(filter.text);
  useEffect(() => setText(filter.text), [filter.text]);

  const history = useInfiniteQuery({
    queryKey: ['transactions', 'history', query],
    queryFn: ({ pageParam }) => transactionHistory(active, filter, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  });
  const options = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const looks = useCategoryLooks();
  const apply = (next: HistoryFilter) => router.replace(historyHref(next));
  const filtered = !isEmptyHistoryFilter(filter);
  const facetsOn =
    filter.from !== null ||
    filter.to !== null ||
    filter.minAmount !== null ||
    filter.maxAmount !== null ||
    filter.types.length + filter.walletIds.length + filter.categoryIds.length > 0 ||
    filter.priorities.length + filter.currencies.length + filter.personIds.length > 0 ||
    filter.tagIds.length + filter.eventIds.length + filter.merchantIds.length > 0 ||
    filter.assetIds.length > 0 ||
    filter.forPersonIds.length + filter.cardIds.length > 0 ||
    filter.forNotAttributed ||
    filter.walletCash !== null ||
    filter.debtRelated;
  const chips = useMemo(() => {
    const find = (list: readonly { id: string; name: string }[] | undefined, id: string) =>
      list?.find((o) => o.id === id)?.name ?? null;
    const data = options.data;
    return historyChips(
      filter,
      {
        wallet: (id) => find(data?.wallets, id),
        category: (id) => find(data?.categories.expense, id) ?? find(data?.categories.income, id),
        person: (id) => {
          const name = find(data?.people, id);
          return name === null
            ? null
            : personDisplayName(name, id === data?.selfPersonId, language);
        },
        tag: (id) => find(data?.tags, id),
        event: (id) => find(data?.events, id),
        card: (id) => find(data?.cards, id),
        merchant: (id) => find(data?.merchants, id),
        asset: (id) => find(data?.assets, id),
      },
      language,
      dates,
    );
  }, [filter, options.data, language, dates]);
  const days = history.data ? historyDays(history.data.pages) : [];

  return (
    <section className="screen screen-wide" data-screen-id="S03" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S03')}
        </h1>
        <Link className="button-primary link-button" href={editorHref({ action: 'create' })}>
          {t('txlist.add')}
        </Link>
      </div>
      <ConflictBanner />

      <div className="history-tools">
        <form
          role="search"
          className="search-bar history-search"
          onSubmit={(e) => {
            e.preventDefault();
            apply({ ...filter, text: text.slice(0, 200) });
          }}
        >
          <Icon name="search" size={18} />
          <label className="visually-hidden" htmlFor="history-search">
            {t('txlist.search')}
          </label>
          <input
            id="history-search"
            className="search-bar-input"
            type="search"
            value={text}
            maxLength={200}
            aria-describedby="history-search-hint"
            onChange={(e) => setText(e.target.value)}
          />
          {/* D3: search runs on Enter or this button, as before; never while typing. */}
          <button type="submit" className="icon-target search-go">
            <Icon name="forward" size={20} />
            <span className="visually-hidden">{t('txlist.search')}</span>
          </button>
        </form>
        <button
          type="button"
          className={`button-secondary button-compact history-filters${facetsOn ? ' is-on' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
        >
          <Icon name="filter" size={18} />
          {facetsOn ? t('txlist.filters.active') : t('txlist.filters')}
        </button>
      </div>
      <p id="history-search-hint" className="hint">
        {t('txlist.search.hint')}
      </p>

      {chips.length > 0 && (
        <div className="history-chips" role="group" aria-label={t('txlist.chips')}>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="filter-chip filter-chip-remove"
              data-testid={`chip-${chip.key}`}
              aria-label={t('txlist.chip.remove', { name: chip.label })}
              onClick={() => apply(chip.remove(filter))}
            >
              <span>{chip.label}</span>
              <Icon name="close" size={14} />
            </button>
          ))}
          <button
            type="button"
            className="history-clear"
            onClick={() => {
              setSheetOpen(false);
              apply({ ...filter, ...CLEARED });
            }}
          >
            {t('txlist.clear')}
          </button>
        </div>
      )}

      <Sheet open={sheetOpen} title={t('screen.S19')} onClose={() => setSheetOpen(false)}>
        <FilterSheet
          filter={filter}
          onApply={(next) => {
            setSheetOpen(false);
            apply({ ...next, text: filter.text });
          }}
        />
      </Sheet>

      {history.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : history.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void history.refetch()} />
      ) : days.length === 0 ? (
        <div className="card" data-testid="history-empty">
          <EmptyState
            icon={filtered ? 'search' : 'transactions'}
            title={filtered ? t('txlist.noResults') : t('txlist.empty')}
            action={
              <div className="actions empty-state-actions">
                <Link
                  className="button-primary link-button"
                  href={editorHref({ action: 'create' })}
                >
                  {t('txlist.add')}
                </Link>
                {filtered && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => apply({ ...filter, ...CLEARED })}
                  >
                    {t('txlist.clear')}
                  </button>
                )}
              </div>
            }
          />
        </div>
      ) : (
        <>
          <div data-testid="history-days">
            {days.map((day) => (
              <Day key={day.date} day={day} looks={looks} />
            ))}
          </div>
          {history.hasNextPage ? (
            <div className="actions">
              <button
                type="button"
                className="button-secondary"
                disabled={history.isFetchingNextPage}
                onClick={() => void history.fetchNextPage()}
              >
                {history.isFetchingNextPage ? t('common.loading') : t('txlist.loadMore')}
              </button>
            </div>
          ) : (
            <p className="hint">{t('txlist.end')}</p>
          )}
        </>
      )}
    </section>
  );
}

const CLEARED = {
  text: '',
  from: null,
  to: null,
  minAmount: null,
  maxAmount: null,
  types: [],
  walletIds: [],
  categoryIds: [],
  priorities: [],
  currencies: [],
  personIds: [],
  tagIds: [],
  eventIds: [],
  merchantIds: [],
  assetIds: [],
  forPersonIds: [],
  forNotAttributed: false,
  cardIds: [],
  walletCash: null,
  debtRelated: false,
} satisfies HistoryFilter;

function Day({ day, looks }: { day: HistoryDayView; looks: ReadonlyMap<string, CategoryLook> }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const headingId = `day-${day.date}`;
  return (
    <section className="history-day card" aria-labelledby={headingId} data-date={day.date}>
      <div className="day-heading">
        <h2 id={headingId} className="section-title">
          {formatDayHeading(day.date, language, dates)}
        </h2>
        {day.totals.map((total) => (
          <p key={total.currency} className="day-totals">
            {total.incomeMinor > 0 && (
              <span>
                {t('txlist.day.income')}:{' '}
                <AmountText money={{ currency: total.currency, amountMinor: total.incomeMinor }} />
              </span>
            )}
            {total.expenseMinor > 0 && (
              <span>
                {t('txlist.day.expense')}:{' '}
                <AmountText money={{ currency: total.currency, amountMinor: total.expenseMinor }} />
              </span>
            )}
            {total.refundsMinor > 0 && (
              <span data-testid="day-refunds">
                {t('txlist.day.refunds')}:{' '}
                <AmountText money={{ currency: total.currency, amountMinor: total.refundsMinor }} />
              </span>
            )}
            {total.incomeReturnsMinor > 0 && (
              <span data-testid="day-income-returns">
                {t('tx.type.incomeReturn')}:{' '}
                <AmountText
                  money={{ currency: total.currency, amountMinor: total.incomeReturnsMinor }}
                />
              </span>
            )}
          </p>
        ))}
      </div>
      <ul className="history-list">
        {day.rows.map((row) => (
          <Row key={row.ref.id} row={row} looks={looks} />
        ))}
      </ul>
    </section>
  );
}

/** What S03 shows for a row, shared with Home's recent transactions (PR 2C). */
export function historyRowParts(row: HistoryRow, t: ReturnType<typeof useLanguage>['t']) {
  const { record } = row;
  const at =
    record.type === 'transfer'
      ? record.transfer
      : record.type === 'refund'
        ? record.refund
        : record.transaction;
  // ADR-049 (EP-113): a paid charge on money lent given back; never an expense refund.
  const incomeReturn = record.type === 'refund' && record.refund.returnsIncome === true;
  const title =
    record.type === 'transfer'
      ? t('tx.type.transfer')
      : incomeReturn
        ? t(
            // ADR-050 (EP-116): a return of an income names it; a charge return names its debt.
            record.refund.originalTransactionId !== null
              ? 'txlist.incomeTxReturnRow'
              : 'txlist.incomeReturnRow',
            { category: row.categoryName ?? t('txlist.noCategory') },
          )
        : record.type === 'refund'
          ? t('txlist.refundRow', { category: row.categoryName ?? t('txlist.noCategory') })
          : row.isFee
            ? t('txlist.fee')
            : row.split
              ? t('txlist.split')
              : (row.categoryName ?? t('txlist.noCategory'));
  // ADR-048: a refund off what is owed moved no cash, so it names no wallet.
  const where =
    record.type === 'transfer'
      ? t('txlist.transferRow', { from: row.walletName, to: row.destinationName ?? '' })
      : record.type === 'refund' && record.refund.againstDebtId !== undefined && !incomeReturn
        ? t('history.offDebt')
        : row.walletName;
  const money: Money =
    record.type === 'transfer'
      ? { currency: record.transfer.sourceCurrency, amountMinor: record.transfer.sourceAmountMinor }
      : record.type === 'refund'
        ? { currency: record.refund.currency, amountMinor: record.refund.amountMinor }
        : { currency: record.transaction.currency, amountMinor: record.transaction.amountMinor };
  const kind = record.type === 'transaction' ? record.transaction.kind : undefined;
  const categoryId =
    record.type === 'transfer'
      ? null
      : record.type === 'refund'
        ? (record.refund.categoryId ?? (incomeReturn ? record.categoryId : null))
        : (record.transaction.allocations?.[0]?.categoryId ?? record.transaction.categoryId);
  return { at, title, where, money, kind, categoryId, voided: at.status === 'void' };
}

function Row({ row, looks }: { row: HistoryRow; looks: ReadonlyMap<string, CategoryLook> }) {
  const { language, t } = useLanguage();
  const { record } = row;
  const { at, title, where, money, kind, categoryId, voided } = historyRowParts(row, t);
  const conflicted = useConflictedIds().has(row.ref.id);
  const photos = usePhotoCounts().get(row.ref.id) ?? 0;
  const look = categoryId ? looks.get(categoryId) : undefined;
  const recurring = record.type === 'transaction' && record.transaction.origin === 'recurring';
  // Marks are written out, so colour is never the only cue (PR 2E). They sit in one
  // element, so the desktop columns can place them under the title.
  const marks = [
    record.type === 'transfer' ? t('tx.type.transfer') : null,
    record.type === 'refund'
      ? t(record.refund.returnsIncome === true ? 'tx.type.incomeReturn' : 'tx.type.refund')
      : null,
  ].filter((m): m is string => m !== null);
  if (row.split) marks.push(t('txlist.splitCount', { count: String(row.split.lineCount) }));
  // EP-038: a purchase or charge paid in installments.
  if (record.type === 'transaction' && record.transaction.financedByDebtId !== undefined) {
    marks.push(t('txlist.financed'));
  }
  // EP-040: who it is for; EP-041: the card.
  if (row.forPeople) {
    marks.push(
      t('txlist.for', {
        names: row.forPeople.map((p) => personDisplayName(p.name, p.isSelf, language)).join(', '),
      }),
    );
  }
  if (row.forNeedsReview) marks.push(t('family.needsReview'));
  if (row.cardName) marks.push(t('txlist.card', { name: row.cardName }));
  // EP-017: a receipt, and a payment that is part of a purchase from several wallets.
  if (row.hasReceipt) marks.push(t('txlist.receipt'));
  if (row.inPurchase) marks.push(t('txlist.purchase'));
  const marked =
    marks.length > 0 || recurring || voided || conflicted || photos > 0 || !!row.eventName;
  return (
    <li
      className="history-row"
      data-testid="history-row"
      data-type={record.type}
      data-voided={voided || undefined}
      data-conflict={conflicted || undefined}
    >
      <TransactionListItem
        icon={look?.icon ?? categoryIconName(null)}
        colorKey={look?.key}
        title={title}
        meta={
          <>
            <span className="tx-col-where">{where}</span>
            <span className="tx-col-time">
              {formatTime(at.occurredAt, at.occurredTz, language)}
            </span>
            {at.note && <span className="tx-col-note note-preview">{at.note}</span>}
            {row.forMatchingMinor !== undefined && (
              <span className="tx-col-note" data-testid="for-part">
                {t('txlist.forPart', {
                  part: toIsolatedText(
                    formatAmount(
                      { currency: money.currency, amountMinor: row.forMatchingMinor },
                      language,
                    ),
                  ),
                  total: toIsolatedText(formatAmount(money, language)),
                })}
              </span>
            )}
            {row.matchingMinor !== undefined && (
              <span className="tx-col-note" data-testid="split-part">
                {t('txlist.splitPart', {
                  part: toIsolatedText(
                    formatAmount(
                      { currency: money.currency, amountMinor: row.matchingMinor },
                      language,
                    ),
                  ),
                  total: toIsolatedText(formatAmount(money, language)),
                })}
              </span>
            )}
          </>
        }
        money={money}
        {...(kind ? { kind } : {})}
        href={detailHref(row.ref)}
        transfer={record.type === 'transfer'}
        voided={voided}
        {...(marked
          ? {
              status: (
                <>
                  {marks.map((m) => (
                    <span key={m}>{m}</span>
                  ))}
                  {row.eventName && (
                    <span className="tx-item-flag" data-testid="event-mark">
                      <Icon name="event" size={12} />
                      {t('txlist.event', { name: row.eventName })}
                    </span>
                  )}
                  {recurring && (
                    <span className="tx-item-flag">
                      <Icon name="recurring" size={12} />
                      {t('ds.recurring')}
                    </span>
                  )}
                  {voided && <span className="badge-voided">{t('tx.voided')}</span>}
                  {photos > 0 && <PhotoMark count={photos} />}
                  {conflicted && (
                    <span className="history-mark" data-testid="conflict-mark">
                      {t('conflict.mark')}
                    </span>
                  )}
                </>
              ),
            }
          : {})}
      />
    </li>
  );
}
