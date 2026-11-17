'use client';

import {
  historyDays,
  historyFilterFromParams,
  historyFilterToParams,
  isEmptyHistoryFilter,
  transactionHistory,
  type HistoryDayView,
  type HistoryRow,
} from '@expense-planner/application';
import type { HistoryFilter, Money } from '@expense-planner/contracts';
import { formatDayHeading, formatTime } from '@expense-planner/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ConflictBanner, useConflictedIds } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { detailHref, editorHref } from '../transactions/parts.ts';
import { FilterSheet } from './FilterSheet.tsx';
import { ScreenError } from '../components/ScreenError.tsx';

export const HISTORY_PATH = '/more/transactions/';

export function historyHref(filter: HistoryFilter): string {
  const query = new URLSearchParams(historyFilterToParams(filter)).toString();
  return query ? `${HISTORY_PATH}?${query}` : HISTORY_PATH;
}

/**
 * S03 transaction history (EP-011): newest first, grouped by day with each day's income and
 * expenses, paged with "Load more". The filters live in the address (S19), so a filtered
 * history can be linked and survives a reload. Reading never writes.
 */
export function HistoryScreen() {
  const params = useSearchParams();
  const query = params.toString();
  const filter = useMemo(
    () => historyFilterFromParams(Object.fromEntries(new URLSearchParams(query))),
    [query],
  );
  const { active } = useServices();
  const { t } = useLanguage();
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
  const apply = (next: HistoryFilter) => router.replace(historyHref(next));
  const filtered = !isEmptyHistoryFilter(filter);
  const facetsOn =
    filter.from !== null ||
    filter.to !== null ||
    filter.minAmount !== null ||
    filter.maxAmount !== null ||
    filter.types.length + filter.walletIds.length + filter.categoryIds.length > 0 ||
    filter.priorities.length > 0;
  const days = history.data ? historyDays(history.data.pages) : [];

  return (
    <section className="screen" data-screen-id="S03" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S03')}
        </h1>
        <Link className="button-primary link-button" href={editorHref({ action: 'create' })}>
          {t('txlist.add')}
        </Link>
      </div>
      <ConflictBanner />

      <form
        role="search"
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          apply({ ...filter, text: text.slice(0, 200) });
        }}
      >
        <label className="label visually-hidden" htmlFor="history-search">
          {t('txlist.search')}
        </label>
        <input
          id="history-search"
          className="input"
          type="search"
          value={text}
          maxLength={200}
          aria-describedby="history-search-hint"
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="button-secondary">
          {t('txlist.search')}
        </button>
      </form>
      <p id="history-search-hint" className="hint">
        {t('txlist.search.hint')}
      </p>

      <div className="actions actions-start">
        <button
          type="button"
          className="button-secondary"
          aria-expanded={sheetOpen}
          aria-controls="filter-sheet"
          onClick={() => setSheetOpen((open) => !open)}
        >
          {facetsOn ? t('txlist.filters.active') : t('txlist.filters')}
        </button>
        {filtered && (
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setSheetOpen(false);
              apply({ ...filter, ...CLEARED });
            }}
          >
            {t('txlist.clear')}
          </button>
        )}
      </div>

      {sheetOpen && (
        <FilterSheet
          filter={filter}
          onApply={(next) => {
            setSheetOpen(false);
            apply({ ...next, text: filter.text });
          }}
          onClose={() => setSheetOpen(false)}
        />
      )}

      {history.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : history.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void history.refetch()} />
      ) : days.length === 0 ? (
        <div className="card" data-testid="history-empty">
          <p className="empty">{filtered ? t('txlist.noResults') : t('txlist.empty')}</p>
          <div className="actions actions-start">
            <Link className="button-primary link-button" href={editorHref({ action: 'create' })}>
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
        </div>
      ) : (
        <>
          <div data-testid="history-days">
            {days.map((day) => (
              <Day key={day.date} day={day} />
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
} satisfies HistoryFilter;

function Day({ day }: { day: HistoryDayView }) {
  const { language, t } = useLanguage();
  const headingId = `day-${day.date}`;
  return (
    <section className="history-day" aria-labelledby={headingId} data-date={day.date}>
      <div className="day-heading">
        <h2 id={headingId} className="section-title">
          {formatDayHeading(day.date, language)}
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
          </p>
        ))}
      </div>
      <ul className="history">
        {day.rows.map((row) => (
          <Row key={row.ref.id} row={row} />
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
  const title =
    record.type === 'transfer'
      ? t('tx.type.transfer')
      : record.type === 'refund'
        ? t('txlist.refundRow', { category: row.categoryName ?? t('txlist.noCategory') })
        : row.isFee
          ? t('txlist.fee')
          : (row.categoryName ?? t('txlist.noCategory'));
  const where =
    record.type === 'transfer'
      ? t('txlist.transferRow', { from: row.walletName, to: row.destinationName ?? '' })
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
        ? record.refund.categoryId
        : record.transaction.categoryId;
  return { at, title, where, money, kind, categoryId, voided: at.status === 'void' };
}

function Row({ row }: { row: HistoryRow }) {
  const { language, t } = useLanguage();
  const { record } = row;
  const { at, title, where, money, kind, voided } = historyRowParts(row, t);
  const conflicted = useConflictedIds().has(row.ref.id);
  const note = at.note;
  return (
    <li
      className="history-item"
      data-testid="history-row"
      data-type={record.type}
      data-voided={voided || undefined}
      data-conflict={conflicted || undefined}
    >
      <Link className="history-label" href={detailHref(row.ref)}>
        {title}
      </Link>
      <span className={voided ? 'history-delta amount-voided' : 'history-delta'}>
        {kind ? <AmountText money={money} kind={kind} /> : <AmountText money={money} />}
      </span>
      <span className="hint">
        {where} · {formatTime(at.occurredAt, at.occurredTz, language)}
        {voided && (
          <>
            {' '}
            <span className="badge badge-voided">{t('tx.voided')}</span>
          </>
        )}
        {conflicted && (
          <>
            {' '}
            <span className="badge history-mark" data-testid="conflict-mark">
              {t('conflict.mark')}
            </span>
          </>
        )}
      </span>
      {note && <span className="hint note-preview">{note}</span>}
    </li>
  );
}
