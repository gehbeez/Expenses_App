'use client';

import {
  drillDownFilter,
  expenseHistoryTypes,
  dashboard,
  dismissChecklist,
  type Checklist,
  type DashboardPeriod,
  type DashboardView,
} from '@expense-planner/application';
import { type CurrencyCode, type HistoryFilter, type Money } from '@expense-planner/contracts';
import { formatAmount, formatLocalDate, toIsolatedText } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RecurringNotice } from '../recurring/CatchUp.tsx';
import { ScreenError } from './ScreenError.tsx';
import { IncompleteNotice } from './IncompleteNotice.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { LAST_CORE_WIDGET, renderWidget, type WidgetContext } from '../dashboard/widgets.tsx';
import { ExportReminder } from '../settings/DataCard.tsx';
import { AwaitingDataNotice } from '../sync/CloudScreen.tsx';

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
    queryFn: () => dashboard(deps, active, period, currency, { exportStep: true }),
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
      <ConflictBanner />
      <IncompleteNotice count={view.data?.unreadable} />
      <AwaitingDataNotice />
      <RecurringNotice />
      <ExportReminder />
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

const STEP_LINKS = {
  wallet: '/wallets/new/',
  expense: '/add/',
  budget: '/budget/',
  export: '/more/settings/',
} as const;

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
  const money = (amountMinor: number): Money => ({ currency: s.currency, amountMinor });
  const text = (amountMinor: number) => toIsolatedText(formatAmount(money(amountMinor), language));
  const link = (f: Partial<HistoryFilter>) => historyHref(drillDownFilter(s.period, s.currency, f));
  const [from, setFrom] = useState(s.period.from);
  const [to, setTo] = useState(s.period.to);
  const [dateError, setDateError] = useState(false);
  const empty = s.incomeMinor === 0 && s.grossExpenseMinor === 0 && s.refundsMinor === 0;
  const ctx: WidgetContext = {
    summary: s,
    categoryNames: view.categoryNames,
    link,
    text,
    money,
    expenseTypes: expenseHistoryTypes(s.refundsMinor),
  };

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

      {view.widgets.map((w) => (
        <Fragment key={w.id}>
          {renderWidget(w, ctx)}
          {/* Today's S02 order: no breakdown without activity, then the history link. */}
          {w.id === 'tiles' && empty && <p className="empty card">{t('home.noData')}</p>}
          {w.id === LAST_CORE_WIDGET(view) && !empty && (
            <p>
              <Link href={link({})}>{t('home.seeTransactions')}</Link>
            </p>
          )}
        </Fragment>
      ))}
    </>
  );
}
