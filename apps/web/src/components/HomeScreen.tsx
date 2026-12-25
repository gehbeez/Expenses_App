'use client';

import {
  anyAttribution,
  drillDownFilter,
  expenseHistoryTypes,
  dashboard,
  dismissChecklist,
  transactionHistory,
  walletOverview,
  homeLayout,
  type Checklist,
  type DashboardPeriod,
  type DashboardView,
  type HomeSectionId,
} from '@expense-planner/application';
import { type CurrencyCode, type HistoryFilter, type Money } from '@expense-planner/contracts';
import {
  formatAmount,
  formatLocalDate,
  preferredDashboardPath,
  takeStartRedirect,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RecurringNotice } from '../recurring/CatchUp.tsx';
import { ScreenError } from './ScreenError.tsx';
import { useCategoryLooks } from './categoryLooks.ts';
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
import { CustomizeHome, useFormFactor } from '../dashboard/homeLayout.tsx';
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
  // Null: the period and currency this form factor's preferences open with (EP-053).
  const [period, setPeriod] = useState<DashboardPeriod | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode | null>(null);
  const formFactor = useFormFactor();
  const view = useQuery({
    // Refreshed by every change event (AppProvider, ADR-015).
    queryKey: ['dashboard', period, currency, formFactor],
    queryFn: () => dashboard(deps, active, period, currency, { exportStep: true, formFactor }),
    // Keep the previous summary on screen while another period or currency loads.
    placeholderData: (previous) => previous,
  });
  // F-15.16 (D1): once per app run, a start on Home opens the preferred dashboard. Pushed, so
  // Back returns to Home.
  const router = useRouter();
  const preferred = view.data?.preferences.preferredDashboard;
  const loaded = view.data !== undefined;
  useEffect(() => {
    if (!loaded || !takeStartRedirect()) return;
    const path = preferredDashboardPath(preferred);
    if (path) router.push(path);
  }, [loaded, preferred, router]);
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
        <Summary
          view={view.data}
          period={view.data.period}
          onPeriod={setPeriod}
          onCurrency={setCurrency}
        />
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
  // EP-058 (section 3): the link to S22 shows once any expense is for someone.
  const attributed = useQuery({
    queryKey: ['family', 'exists'],
    queryFn: () => anyAttribution(active),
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
  /** One Home section, in the order and columns the preferences give (EP-053, D3). */
  const section = (id: HomeSectionId): ReactNode => {
    const node =
      id === 'quickActions' ? (
        <HomeQuickActions />
      ) : id === 'wallets' ? (
        wallets.data && <WalletsSection overview={wallets.data} />
      ) : id === 'recent' ? (
        recent.data && <RecentSection rows={recent.data.rows} ctx={ctx} />
      ) : (
        renderWidget(id, widgets, ctx)
      );
    return node ? <Fragment key={id}>{node}</Fragment> : null;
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
        {attributed.data === true && (
          <Link className="section-link" href="/more/family/" data-testid="home-family-link">
            {t('family.homeLink')}
          </Link>
        )}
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

      <HeroColumns
        desktop={view.preferences.formFactor === 'desktop'}
        hero={
          <>
            <HeroCard ctx={ctx} widgets={widgets} />
            <FigureNotes ctx={ctx} widgets={widgets} />
            {empty && <p className="empty card">{t('home.noData')}</p>}
          </>
        }
        main={homeLayout(view.preferences, 'main').map(section)}
        side={homeLayout(view.preferences, 'side').map(section)}
        all={homeLayout(view.preferences).map(section)}
      />
      <CustomizeHome
        prefs={view.preferences}
        currencies={view.currencies}
        baseCurrency={active.profile.baseCurrency}
      />
    </div>
  );
}

/**
 * The balance card first, then the sections: one column on phones, in the preferred order; on
 * desktop the two columns of P2-6, each in its own order (D3).
 */
function HeroColumns({
  desktop,
  hero,
  main,
  side,
  all,
}: {
  desktop: boolean;
  hero: ReactNode;
  main: ReactNode[];
  side: ReactNode[];
  all: ReactNode[];
}) {
  if (!desktop) {
    return (
      <div className="span-12 home-column">
        {hero}
        {all}
      </div>
    );
  }
  return (
    <>
      <div className="span-7 home-column">
        {hero}
        {main}
      </div>
      <div className="span-5 home-column">{side}</div>
    </>
  );
}
