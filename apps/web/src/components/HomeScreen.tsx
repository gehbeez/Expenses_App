'use client';

import {
  expenseHistoryTypes,
  dashboard,
  dismissChecklist,
  type Checklist,
  type DashboardPeriod,
  type DashboardView,
} from '@expense-planner/application';
import {
  EMPTY_HISTORY_FILTER,
  type CurrencyCode,
  type HistoryFilter,
} from '@expense-planner/contracts';
import { formatAmount, formatLocalDate, toIsolatedText } from '@expense-planner/ui';
import { RefundLines } from '../refunds/RefundLines.tsx';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { AmountText } from './AmountText.tsx';
import { RecurringNotice } from '../recurring/CatchUp.tsx';
import { ScreenError } from './ScreenError.tsx';
import { IncompleteNotice } from './IncompleteNotice.tsx';

/**
 * S02 home dashboard (EP-012). While there is no data it shows the "Getting started"
 * checklist; otherwise one currency's balances, income and expense, priorities, categories
 * (with subcategories) and a time series for the chosen period. Cards open a filtered S03.
 */
export function HomeScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [period, setPeriod] = useState<DashboardPeriod>({ kind: 'month' });
  const [currency, setCurrency] = useState<CurrencyCode | null>(null);
  const view = useQuery({
    // Refreshed by every change event (AppProvider, ADR-015).
    queryKey: ['dashboard', period, currency],
    queryFn: () => dashboard(deps, active, period, currency),
    // Keep the previous summary on screen while another period or currency loads.
    placeholderData: (previous) => previous,
  });
  const name = active.profile.name;
  return (
    <section className="screen" data-screen-id="S02" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S02')}
      </h1>
      {name && <p className="greeting">{t('home.greeting', { name })}</p>}
      <IncompleteNotice count={view.data?.unreadable} />
      <RecurringNotice />
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.checklist.visible ? (
        <ChecklistCard checklist={view.data.checklist} />
      ) : view.data.summary === null ? (
        <p className="empty">{t('home.empty')}</p>
      ) : (
        <Summary view={view.data} period={period} onPeriod={setPeriod} onCurrency={setCurrency} />
      )}
    </section>
  );
}

const STEP_LINKS = { wallet: '/wallets/new/', expense: '/add/', budget: '/budget/' } as const;

function ChecklistCard({ checklist }: { checklist: Checklist }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  return (
    <div className="card" data-testid="checklist">
      <h2 className="card-title">{t('home.checklist.title')}</h2>
      <ol className="checklist">
        {checklist.steps.map((step) => (
          <li key={step.id} data-step={step.id} data-done={step.done || undefined}>
            <Link href={STEP_LINKS[step.id]}>{t(`home.checklist.${step.id}`)}</Link>
            <span className={step.done ? 'badge' : 'hint'}>
              {step.done ? `✓ ${t('home.checklist.done')}` : t('home.checklist.todo')}
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="button-secondary"
        onClick={() => void dismissChecklist(deps, active)}
      >
        {t('home.checklist.dismiss')}
      </button>
    </div>
  );
}

function Summary({
  view,
  period,
  onPeriod,
  onCurrency,
}: {
  view: DashboardView;
  period: DashboardPeriod;
  onPeriod: (p: DashboardPeriod) => void;
  onCurrency: (c: CurrencyCode) => void;
}) {
  const { language, t } = useLanguage();
  const s = view.summary!;
  const money = (amountMinor: number) => ({ currency: s.currency, amountMinor });
  const text = (amountMinor: number) => toIsolatedText(formatAmount(money(amountMinor), language));
  const link = (f: Partial<HistoryFilter>) =>
    historyHref({ ...EMPTY_HISTORY_FILTER, from: s.period.from, to: s.period.to, ...f });
  const [from, setFrom] = useState(s.period.from);
  const [to, setTo] = useState(s.period.to);
  const [dateError, setDateError] = useState(false);
  const maxCategory = Math.max(1, ...s.expenseCategories.map((c) => c.totalMinor));
  const maxPriority = Math.max(1, ...s.priorities.map((p) => p.totalMinor));
  const maxBucket = Math.max(1, ...s.buckets.flatMap((b) => [b.incomeMinor, b.expenseMinor]));
  const width = (value: number, max: number) => `${Math.round((Math.max(0, value) / max) * 100)}%`;
  const empty = s.incomeMinor === 0 && s.grossExpenseMinor === 0 && s.refundsMinor === 0;
  const expenseTypes = expenseHistoryTypes(s.refundsMinor);

  return (
    <>
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="home-period">
            {t('home.period')}
          </label>
          <select
            id="home-period"
            className="input"
            value={period.kind}
            onChange={(e) => {
              const kind = e.target.value as DashboardPeriod['kind'];
              onPeriod(kind === 'custom' ? { kind, period: s.period } : { kind });
            }}
          >
            <option value="week">{t('home.period.week')}</option>
            <option value="month">{t('home.period.month')}</option>
            <option value="custom">{t('home.period.custom')}</option>
          </select>
        </div>
        {view.currencies.length > 1 && (
          <div className="field">
            <label className="label" htmlFor="home-currency">
              {t('home.currency')}
            </label>
            <select
              id="home-currency"
              className="input"
              value={s.currency}
              onChange={(e) => onCurrency(e.target.value as CurrencyCode)}
            >
              {view.currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {period.kind === 'custom' && (
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!from || !to || from > to) {
              setDateError(true);
              return;
            }
            setDateError(false);
            onPeriod({ kind: 'custom', period: { from, to } });
          }}
        >
          <div className="field">
            <label className="label" htmlFor="home-from">
              {t('filter.from')}
            </label>
            <input
              id="home-from"
              className="input"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="home-to">
              {t('filter.to')}
            </label>
            <input
              id="home-to"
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
      <p className="hint" data-testid="period">
        {formatLocalDate(s.period.from, language)} – {formatLocalDate(s.period.to, language)}
      </p>

      <div className="tiles">
        <div className="card tile" data-testid="tile-opening">
          <p className="label">{t('home.opening')}</p>
          <p className="balance">
            <AmountText money={money(s.openingMinor)} />
          </p>
        </div>
        <div className="card tile" data-testid="tile-closing">
          <p className="label">{t('home.closing')}</p>
          <p className="balance">
            <AmountText money={money(s.closingMinor)} />
          </p>
        </div>
        <Link className="card tile" data-testid="tile-income" href={link({ types: ['income'] })}>
          <span className="label">{t('home.income')}</span>
          <span className="balance">
            <AmountText money={money(s.incomeMinor)} kind="income" />
          </span>
        </Link>
        <Link className="card tile" data-testid="tile-expense" href={link({ types: expenseTypes })}>
          <span className="label">{t(s.refundsMinor > 0 ? 'report.net' : 'home.expense')}</span>
          <span className="balance">
            <AmountText money={money(s.expenseMinor)} kind="expense" />
          </span>
          <RefundLines
            currency={s.currency}
            grossMinor={s.grossExpenseMinor}
            refundsMinor={s.refundsMinor}
          />
        </Link>
      </div>
      <p className="hint">{t('home.note', { currency: s.currency })}</p>

      {empty ? (
        <p className="empty card">{t('home.noData')}</p>
      ) : (
        <>
          {s.priorities.length > 0 && (
            <div className="card">
              <h2 className="card-title">{t('home.priorities')}</h2>
              <ul className="bars">
                {s.priorities.map((p) => (
                  <li key={p.priority ?? 'none'}>
                    <Link
                      className="bar-row"
                      href={link({ types: expenseTypes, priorities: [p.priority ?? 'none'] })}
                    >
                      <span className="bar-label">
                        {p.priority ? t(`priority.${p.priority}`) : t('filter.priority.none')}
                      </span>
                      <span className="bar-value">{text(p.totalMinor)}</span>
                      {p.totalMinor > 0 && (
                        <span
                          className="bar"
                          aria-hidden
                          style={{ inlineSize: width(p.totalMinor, maxPriority) }}
                        />
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {s.expenseCategories.length > 0 && (
            <div className="card" data-testid="categories">
              <h2 className="card-title">{t('home.categories')}</h2>
              <ul className="bars">
                {s.expenseCategories.map((c) => {
                  const nameOf = (id: string) => view.categoryNames[id] ?? '';
                  return (
                    <li key={c.categoryId} data-category={nameOf(c.categoryId)}>
                      <Link
                        className="bar-row"
                        href={link({ types: expenseTypes, categoryIds: [c.categoryId] })}
                      >
                        <span className="bar-label">{nameOf(c.categoryId)}</span>
                        <span className="bar-value">{text(c.totalMinor)}</span>
                        {c.totalMinor > 0 && (
                          <span
                            className="bar"
                            aria-hidden
                            style={{ inlineSize: width(c.totalMinor, maxCategory) }}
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
                                    types: expenseTypes,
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
                  );
                })}
              </ul>
            </div>
          )}
          <div className="card">
            <h2 className="card-title">{t('home.trend')}</h2>
            <ul className="bars trend">
              {s.buckets
                .filter((b) => b.incomeMinor > 0 || b.expenseMinor !== 0)
                .map((b) => (
                  <li key={b.from} className="trend-row">
                    <span className="bar-label">
                      {t('home.bucket', {
                        date:
                          b.from === b.to
                            ? formatLocalDate(b.from, language)
                            : `${formatLocalDate(b.from, language)} – ${formatLocalDate(b.to, language)}`,
                        income: text(b.incomeMinor),
                        expense: text(b.expenseMinor),
                      })}
                    </span>
                    <span
                      className="bar bar-income"
                      aria-hidden
                      style={{ inlineSize: width(b.incomeMinor, maxBucket) }}
                    />
                    <span
                      className="bar bar-expense"
                      aria-hidden
                      style={{ inlineSize: width(b.expenseMinor, maxBucket) }}
                    />
                  </li>
                ))}
            </ul>
          </div>
          <p>
            <Link href={link({})}>{t('home.seeTransactions')}</Link>
          </p>
        </>
      )}
    </>
  );
}
