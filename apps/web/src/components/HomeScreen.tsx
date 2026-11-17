'use client';

import {
  categoryOverview,
  drillDownFilter,
  expenseHistoryTypes,
  dashboard,
  dismissChecklist,
  transactionHistory,
  walletOverview,
  type Checklist,
  type DashboardPeriod,
  type DashboardView,
} from '@expense-planner/application';
import { type CurrencyCode, type HistoryFilter, type Money } from '@expense-planner/contracts';
import {
  categoryLook,
  formatAmount,
  formatLocalDate,
  toIsolatedText,
  type CategoryLook,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RecurringNotice } from '../recurring/CatchUp.tsx';
import { ScreenError } from './ScreenError.tsx';
import { IncompleteNotice } from './IncompleteNotice.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import {
  FigureNotes,
  HeroCard,
  HOME_RECENT,
  HomeQuickActions,
  RecentSection,
  WalletsSection,
  renderWidget,
  widgetMap,
  type WidgetContext,
} from '../dashboard/widgets.tsx';
import { SegmentedControl } from './SegmentedControl.tsx';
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
    <section className="screen screen-wide" data-screen-id="S02" aria-labelledby="screen-title">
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

/** Icon and colour per category id, from S11's data (ADR-040, point 5). */
function useCategoryLooks(): ReadonlyMap<string, CategoryLook> {
  const { active } = useServices();
  const overview = useQuery({
    queryKey: ['categories', 'overview'],
    queryFn: () => categoryOverview(active),
  });
  return useMemo(() => {
    const looks = new Map<string, CategoryLook>();
    for (const groups of Object.values(overview.data ?? {})) {
      for (const g of groups) {
        looks.set(g.category.id, categoryLook(g.category));
        for (const c of g.children) {
          looks.set(c.category.id, categoryLook({ ...c.category, parentColor: g.category.color }));
        }
      }
    }
    return looks;
  }, [overview.data]);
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
  const { active } = useServices();
  const { language, t } = useLanguage();
  const s = view.summary!;
  const money = (amountMinor: number): Money => ({ currency: s.currency, amountMinor });
  const text = (amountMinor: number) => toIsolatedText(formatAmount(money(amountMinor), language));
  const link = (f: Partial<HistoryFilter>) => historyHref(drillDownFilter(s.period, s.currency, f));
  const [from, setFrom] = useState(s.period.from);
  const [to, setTo] = useState(s.period.to);
  const [dateError, setDateError] = useState(false);
  const looks = useCategoryLooks();
  // The same reads as S06 and S03, so Home shows what those screens show (D1, D2).
  const wallets = useQuery({
    queryKey: ['wallets', 'overview'],
    queryFn: () => walletOverview(active),
  });
  const recentFilter = drillDownFilter(s.period, s.currency);
  const recent = useQuery({
    queryKey: ['transactions', 'home-recent', recentFilter],
    queryFn: () => transactionHistory(active, recentFilter, null, HOME_RECENT),
  });
  const empty = s.incomeMinor === 0 && s.grossExpenseMinor === 0 && s.refundsMinor === 0;
  const widgets = widgetMap(view.widgets);
  const ctx: WidgetContext = {
    summary: s,
    categoryNames: view.categoryNames,
    looks,
    link,
    text,
    money,
    expenseTypes: expenseHistoryTypes(s.refundsMinor),
  };

  return (
    <div className="page-grid home-grid">
      <div className="span-12 home-controls">
        <SegmentedControl
          label={t('home.period')}
          options={[
            { value: 'week', label: t('home.period.week') },
            { value: 'month', label: t('home.period.month') },
            { value: 'custom', label: t('home.period.custom') },
          ]}
          value={period.kind}
          onChange={(kind) => onPeriod(kind === 'custom' ? { kind, period: s.period } : { kind })}
          wrap
        />
        {view.currencies.length > 1 && (
          <div className="field field-compact">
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
      </div>

      {/* Phones read this column first; desktop puts it at the inline start (P2-6). */}
      <div className="span-7 home-column">
        <HeroCard ctx={ctx} widgets={widgets} />
        <FigureNotes ctx={ctx} widgets={widgets} />
        <HomeQuickActions />
        {wallets.data && <WalletsSection overview={wallets.data} />}
        {empty && <p className="empty card">{t('home.noData')}</p>}
        {renderWidget('categories', widgets, ctx)}
        {renderWidget('trend', widgets, ctx)}
      </div>
      <div className="span-5 home-column">
        {recent.data && <RecentSection rows={recent.data.rows} ctx={ctx} />}
        {renderWidget('budgetsMonth', widgets, ctx)}
        {renderWidget('savings', widgets, ctx)}
        {renderWidget('priorities', widgets, ctx)}
        {renderWidget('debts', widgets, ctx)}
      </div>
    </div>
  );
}
