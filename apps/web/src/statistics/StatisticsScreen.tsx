'use client';

import {
  drillDownFilter,
  expenseHistoryTypes,
  incomeHistoryTypes,
  statisticsView,
  type StatisticsQuery,
  type StatisticsRange,
} from '@expense-planner/application';
import { type CurrencyCode, type HistoryFilter } from '@expense-planner/contracts';
import type { MainCategoryTotal, TrendUnit } from '@expense-planner/domain';
import {
  formatAmount,
  formatLocalDate,
  formatShortDate,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import {
  FinancialTrendChart,
  SpendingDonutChart,
  type ChartSlice,
} from '../components/premium.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { IncomeReturnLines, RefundLines } from '../refunds/RefundLines.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';

const RANGES = ['thisMonth', 'last3Months', 'thisYear', 'custom'] as const;
const UNITS: readonly TrendUnit[] = ['day', 'week', 'month'];

/**
 * S10 statistics (EP-014): one currency at a time; income and expense rankings by main
 * category with subcategories, daily and monthly averages over the days with data, and a
 * trend by day, week or month. Rows open S03 with the same filters.
 */
export function StatisticsScreen() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const [query, setQuery] = useState<StatisticsQuery>({
    range: { kind: 'thisMonth' },
    currency: null,
    walletIds: [],
    categoryIds: [],
    unit: 'day',
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dateError, setDateError] = useState(false);
  const view = useQuery({
    queryKey: ['dashboard', 'statistics', query],
    queryFn: () => statisticsView(deps, active, query),
    // Keep the previous result (and the open filter panel) while new filters load.
    placeholderData: (previous) => previous,
  });
  const set = (changes: Partial<StatisticsQuery>) => setQuery((q) => ({ ...q, ...changes }));
  const looks = useCategoryLooks();
  const s = view.data?.stats ?? null;
  const text = (amountMinor: number | null) =>
    !s
      ? ''
      : amountMinor === null
        ? t('stats.tooLarge')
        : toIsolatedText(formatAmount({ currency: s.currency, amountMinor }, language));
  const link = (f: Partial<HistoryFilter>) =>
    s
      ? historyHref({
          ...drillDownFilter(s.period, s.currency),
          walletIds: query.walletIds,
          categoryIds: query.categoryIds,
          tagIds: query.tagIds ?? [],
          eventIds: query.eventIds ?? [],
          ...f,
        })
      : '/more/transactions/';

  const ranking = (title: string, totals: MainCategoryTotal[], kind: 'income' | 'expense') => {
    const top = Math.max(1, ...totals.map((c) => c.totalMinor));
    const nameOf = (id: string) => view.data?.categoryNames[id] ?? '';
    return (
      <div className="card" data-testid={`ranking-${kind}`}>
        <h2 className="card-title">{title}</h2>
        {totals.length === 0 ? (
          <p className="empty">{t('stats.none')}</p>
        ) : (
          <ol className="bars">
            {totals.map((c) => (
              <li key={c.categoryId} data-category={nameOf(c.categoryId)}>
                <Link
                  className="bar-row"
                  href={link({
                    types:
                      kind === 'expense'
                        ? expenseHistoryTypes(s?.refundsMinor ?? 0)
                        : incomeHistoryTypes(s?.incomeReturnsMinor ?? 0),
                    categoryIds: [c.categoryId],
                  })}
                >
                  <span className="bar-label">{nameOf(c.categoryId)}</span>
                  <span className="bar-value">{text(c.totalMinor)}</span>
                  {c.totalMinor > 0 && (
                    <span
                      className={`bar ${kind === 'income' ? 'bar-income' : ''}`}
                      aria-hidden
                      style={{ inlineSize: `${Math.round((c.totalMinor / top) * 100)}%` }}
                    />
                  )}
                </Link>
                {c.subcategories.length > 0 && (
                  <details className="bar-details">
                    <summary>{t('cat.expand', { name: nameOf(c.categoryId) })}</summary>
                    <ul className="bars">
                      {c.directMinor !== 0 && (
                        <li className="bar-row">
                          <span className="bar-label">
                            {t('home.direct', { name: nameOf(c.categoryId) })}
                          </span>
                          <span className="bar-value">{text(c.directMinor)}</span>
                        </li>
                      )}
                      {c.subcategories.map((sub) => (
                        <li key={sub.categoryId}>
                          <Link
                            className="bar-row"
                            href={link({
                              types:
                                kind === 'expense'
                                  ? expenseHistoryTypes(s?.refundsMinor ?? 0)
                                  : incomeHistoryTypes(s?.incomeReturnsMinor ?? 0),
                              categoryIds: [sub.categoryId],
                            })}
                          >
                            <span className="bar-label">{nameOf(sub.categoryId)}</span>
                            <span className="bar-value">{text(sub.totalMinor)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  };

  const bucketTop = s
    ? Math.max(1, ...s.buckets.flatMap((b) => [b.incomeMinor, b.expenseMinor]))
    : 1;

  return (
    <section className="screen screen-wide" data-screen-id="S10" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S10')}
      </h1>
      <ConflictBanner />
      <IncompleteNotice count={view.data?.unreadable} />
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="stats-range">
            {t('home.period')}
          </label>
          <select
            id="stats-range"
            className="input"
            value={query.range.kind}
            onChange={(e) => {
              const kind = e.target.value as StatisticsRange['kind'];
              if (kind === 'custom') {
                setFrom(s?.period.from ?? '');
                setTo(s?.period.to ?? '');
                set({
                  range: { kind, period: s?.period ?? { from: '2026-01-01', to: '2026-12-31' } },
                });
              } else set({ range: { kind } });
            }}
          >
            {RANGES.map((r) => (
              <option key={r} value={r}>
                {t(`stats.range.${r}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="stats-unit">
            {t('stats.unit')}
          </label>
          <select
            id="stats-unit"
            className="input"
            value={query.unit}
            onChange={(e) => set({ unit: e.target.value as TrendUnit })}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`stats.unit.${u}`)}
              </option>
            ))}
          </select>
        </div>
        {view.data && view.data.currencies.length > 1 && (
          <div className="field">
            <label className="label" htmlFor="stats-currency">
              {t('home.currency')}
            </label>
            <select
              id="stats-currency"
              className="input"
              value={s?.currency ?? ''}
              onChange={(e) => set({ currency: e.target.value as CurrencyCode })}
            >
              {view.data.currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {query.range.kind === 'custom' && (
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!from || !to || from > to) {
              setDateError(true);
              return;
            }
            setDateError(false);
            set({ range: { kind: 'custom', period: { from, to } } });
          }}
        >
          <div className="field">
            <label className="label" htmlFor="stats-from">
              {t('filter.from')}
            </label>
            <input
              id="stats-from"
              className="input"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="stats-to">
              {t('filter.to')}
            </label>
            <input
              id="stats-to"
              className="input"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className="field">
            <button type="submit" className="button-secondary">
              {t('home.apply')}
            </button>
          </div>
          {dateError && (
            <p className="field-error" role="alert">
              {t('home.error.dates')}
            </p>
          )}
        </form>
      )}
      {view.data && (
        <details className="card">
          <summary>{t('txlist.filters')}</summary>
          <fieldset className="field">
            <legend className="label">{t('filter.wallets')}</legend>
            <div className="check-grid">
              {view.data.wallets.map((w) => (
                <label key={w.id} className="check">
                  <input
                    type="checkbox"
                    checked={query.walletIds.includes(w.id)}
                    onChange={() =>
                      set({
                        walletIds: query.walletIds.includes(w.id)
                          ? query.walletIds.filter((x) => x !== w.id)
                          : [...query.walletIds, w.id],
                      })
                    }
                  />
                  <span>{w.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="field">
            <legend className="label">{t('filter.categories')}</legend>
            <div className="check-grid">
              {view.data.categories.map((c) => (
                <label key={c.id} className="check">
                  <input
                    type="checkbox"
                    checked={query.categoryIds.includes(c.id)}
                    onChange={() =>
                      set({
                        categoryIds: query.categoryIds.includes(c.id)
                          ? query.categoryIds.filter((x) => x !== c.id)
                          : [...query.categoryIds, c.id],
                      })
                    }
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {/* EP-039: only once a tag or an event exists. */}
          {(
            [
              ['tagIds', t('filter.tags'), view.data.tags],
              ['eventIds', t('filter.events'), view.data.events],
            ] as const
          ).map(([key, legend, items]) => {
            const chosen = query[key] ?? [];
            return items.length === 0 && chosen.length === 0 ? null : (
              <fieldset key={key} className="field">
                <legend className="label">{legend}</legend>
                <div className="check-grid">
                  {items.map((item) => (
                    <label key={item.id} className="check">
                      <input
                        type="checkbox"
                        checked={chosen.includes(item.id)}
                        onChange={() =>
                          set({
                            [key]: chosen.includes(item.id)
                              ? chosen.filter((x) => x !== item.id)
                              : [...chosen, item.id],
                          })
                        }
                      />
                      <span>{item.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}
        </details>
      )}

      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : s === null ? (
        <p className="empty card">{t('stats.noWallets')}</p>
      ) : (
        <>
          <p className="hint" data-testid="stats-period">
            {formatLocalDate(s.period.from, language)} – {formatLocalDate(s.period.to, language)} ·{' '}
            {t('stats.currencyNote', { currency: s.currency })}
          </p>
          <div className="tiles">
            <Link
              className="card tile"
              data-testid="stats-income"
              href={link({ types: incomeHistoryTypes(s.incomeReturnsMinor) })}
            >
              <span className="label">
                {t(s.incomeReturnsMinor > 0 ? 'report.netIncome' : 'stats.income')}
              </span>
              <span className="balance">
                <AmountText
                  money={{ currency: s.currency, amountMinor: s.incomeMinor }}
                  kind="income"
                />
              </span>
              <IncomeReturnLines
                currency={s.currency}
                grossMinor={s.grossIncomeMinor}
                returnedMinor={s.incomeReturnsMinor}
              />
            </Link>
            <Link
              className="card tile"
              data-testid="stats-expense"
              href={link({ types: expenseHistoryTypes(s.refundsMinor) })}
            >
              <span className="label">
                {t(s.refundsMinor > 0 ? 'report.net' : 'stats.expense')}
              </span>
              <span className="balance">
                <AmountText
                  money={{ currency: s.currency, amountMinor: s.expenseMinor }}
                  kind="expense"
                />
              </span>
              <RefundLines
                currency={s.currency}
                grossMinor={s.grossExpenseMinor}
                refundsMinor={s.refundsMinor}
              />
            </Link>
            <div className="card tile" data-testid="stats-net">
              <p className="label">{t('stats.net')}</p>
              <p className="balance">
                <AmountText money={{ currency: s.currency, amountMinor: s.netMinor }} />
              </p>
            </div>
          </div>
          <div className="card" data-testid="stats-averages">
            {s.coverage && s.daily && s.monthly ? (
              <>
                <dl className="facts">
                  <div className="fact">
                    <dt className="hint">{t('stats.dailyAvg')}</dt>
                    <dd data-testid="avg-daily">
                      {t('stats.expense')}: {text(s.daily.expenseMinor)} · {t('stats.income')}:{' '}
                      {text(s.daily.incomeMinor)}
                    </dd>
                  </div>
                  <div className="fact">
                    <dt className="hint">{t('stats.monthlyAvg')}</dt>
                    <dd data-testid="avg-monthly">
                      {t('stats.expense')}: {text(s.monthly.expenseMinor)} · {t('stats.income')}:{' '}
                      {text(s.monthly.incomeMinor)}
                    </dd>
                  </div>
                </dl>
                <p className="hint">
                  {t('stats.coverage', {
                    from: formatLocalDate(s.coverage.from, language),
                    to: formatLocalDate(s.coverage.to, language),
                  })}
                </p>
              </>
            ) : (
              <p className="empty">{t('stats.noCoverage')}</p>
            )}
          </div>
          {/* D3: charts above the ranking and trend lists, which stay as their text form. */}
          {(s.expense.some((c) => c.totalMinor > 0) || s.buckets.length > 0) && (
            <div className="stats-charts">
              {s.expense.some((c) => c.totalMinor > 0) && (
                <div className="card" data-testid="stats-donut">
                  <SpendingDonutChart
                    title={t('home.categories')}
                    slices={s.expense.map((c): ChartSlice => ({
                      key: c.categoryId,
                      label: view.data?.categoryNames[c.categoryId] ?? '',
                      money: { currency: s.currency, amountMinor: c.totalMinor },
                      colorKey: looks.get(c.categoryId)?.key,
                    }))}
                    total={{
                      currency: s.currency,
                      // The ring's total is what it draws: categories above zero (as Home).
                      amountMinor: s.expense.reduce((sum, c) => sum + Math.max(0, c.totalMinor), 0),
                    }}
                  />
                </div>
              )}
              {s.buckets.length > 0 && (
                <div className="card" data-testid="stats-trend-chart">
                  <FinancialTrendChart
                    title={t('home.trend.spending')}
                    points={s.buckets.map((b) => ({
                      key: b.from,
                      label:
                        b.from === b.to
                          ? formatShortDate(b.from, language)
                          : `${formatShortDate(b.from, language)} – ${formatShortDate(b.to, language)}`,
                      money: { currency: s.currency, amountMinor: b.expenseMinor },
                    }))}
                  />
                </div>
              )}
            </div>
          )}
          {ranking(t('stats.expenseRanking'), s.expense, 'expense')}
          {ranking(t('stats.incomeRanking'), s.income, 'income')}
          {s.buckets.length > 0 && (
            <div className="card" data-testid="stats-trend">
              <h2 className="card-title">{t('home.trend')}</h2>
              <ul className="bars trend">
                {s.buckets.map((b) => (
                  <li key={b.from} className="trend-row">
                    <Link className="bar-label" href={link({ from: b.from, to: b.to })}>
                      {t('home.bucket', {
                        date:
                          b.from === b.to
                            ? formatLocalDate(b.from, language)
                            : `${formatLocalDate(b.from, language)} – ${formatLocalDate(b.to, language)}`,
                        income: text(b.incomeMinor),
                        expense: text(b.expenseMinor),
                      })}
                    </Link>
                    <span
                      className="bar bar-income"
                      aria-hidden
                      style={{ inlineSize: `${Math.round((b.incomeMinor / bucketTop) * 100)}%` }}
                    />
                    <span
                      className="bar bar-expense"
                      aria-hidden
                      style={{
                        inlineSize: `${Math.round((Math.max(0, b.expenseMinor) / bucketTop) * 100)}%`,
                      }}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
