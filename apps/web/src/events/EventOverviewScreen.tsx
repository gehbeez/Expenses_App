'use client';

// EP-061 (S25; Release 2 plan, D6): the Events & Trips dashboard on web. Read only. Each event's
// figures are its own S29 figures, in one currency, net of refunds; the totals add them up, and an
// expense is in at most one event, so nothing counts twice. Spending by person (F-10.04) adds up
// to the net; every figure opens S03 on the records it counts.
import {
  EVENTS_DASHBOARD_RULES,
  eventsDashboard,
  historyFilterOptions,
  type EventsDashboard,
} from '@expense-planner/application';
import type { Money } from '@expense-planner/contracts';
import { formatBasisPoints, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { DashboardFilterBar } from '../components/DashboardFilterBar.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { CategoryIcon, EmptyState, PremiumBalanceCard } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { BudgetBar, useEventDates } from './EventScreens.tsx';
import { eventHref, eventsHref } from './parts.ts';

const RANGES = [...EVENTS_DASHBOARD_RULES.ranges, 'custom' as const];

function EventsView({ view }: { view: EventsDashboard }) {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const datesOf = useEventDates();
  const looks = useCategoryLooks();
  const names = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const categoryName = (id: string) =>
    names.data?.categories.expense.find((c) => c.id === id)?.name ?? t('txlist.noCategory');
  const money = (amountMinor: number): Money => ({ currency: view.currency, amountMinor });
  const drill = (more: Partial<typeof view.drill>) => historyHref({ ...view.drill, ...more });
  const { total } = view;
  return (
    <>
      <PremiumBalanceCard
        label={t('evDash.total')}
        money={money(total.netMinor)}
        period={t('evDash.eventsCount', { count: String(view.rows.length) })}
        icon="event"
        amountTestId="ev-dash-net"
      >
        <dl className="balance-card-lines">
          {total.refundsMinor > 0 && (
            <>
              <div>
                <dt>{t('event.gross')}</dt>
                <dd data-testid="ev-dash-gross">
                  <AmountText money={money(total.grossMinor)} />
                </dd>
              </div>
              <div>
                <dt>{t('event.refunds')}</dt>
                <dd data-testid="ev-dash-refunds">
                  <AmountText money={money(total.refundsMinor)} />
                </dd>
              </div>
            </>
          )}
          {view.incomeMinor > 0 && (
            <div>
              <dt>{t('event.income')}</dt>
              <dd data-testid="ev-dash-income">
                <AmountText money={money(view.incomeMinor)} kind="income" />
              </dd>
            </div>
          )}
        </dl>
      </PremiumBalanceCard>
      {view.rows.length > 0 && (
        <p>
          <Link href={drill({})} data-testid="ev-dash-see-all">
            {t('evDash.seeAll')}
          </Link>
        </p>
      )}

      <div className="page-grid">
        <div className="card" data-testid="ev-dash-events">
          <h2 className="card-title">{t('evDash.events')}</h2>
          {view.rows.length === 0 ? (
            <p className="hint">{t('evDash.noneInPeriod')}</p>
          ) : (
            <ul className="history">
              {view.rows.map((row) => (
                <li
                  key={row.event.id}
                  className="history-item event-overview-row"
                  data-testid="ev-dash-event"
                  data-event-id={row.event.id}
                >
                  <Link className="history-label" href={eventHref(row.event.id)}>
                    {row.event.name}
                  </Link>
                  <span className="history-delta" data-testid="ev-dash-event-net">
                    {row.flow.grossMinor === 0 && row.flow.refundsMinor === 0 ? (
                      <span className="hint">
                        {t('evDash.noSpending', { currency: view.currency })}
                      </span>
                    ) : (
                      <Link href={drill({ eventIds: [row.event.id] })}>
                        <AmountText money={money(row.flow.netMinor)} />
                      </Link>
                    )}
                  </span>
                  <span className="hint">
                    {datesOf(row.event)}
                    {row.archived && ` · ${t('ds.archived')}`}
                  </span>
                  <BudgetBar name={row.event.name} budget={row.budget} />
                  {row.topCategories.length > 0 && (
                    <p className="hint" data-testid="ev-dash-event-top">
                      {row.topCategories
                        .map((c) =>
                          c.shareBp === null
                            ? categoryName(c.categoryId)
                            : `${categoryName(c.categoryId)} ${formatBasisPoints(c.shareBp)}`,
                        )
                        .join(' · ')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {view.byCategory.length > 0 && (
          <div className="card" data-testid="ev-dash-categories">
            <h2 className="card-title">{t('event.byCategory')}</h2>
            <ul className="history">
              {view.byCategory.map((line) => {
                const look = looks.get(line.categoryId);
                return (
                  <li key={line.categoryId} className="history-item" data-testid="ev-dash-category">
                    <CategoryIcon
                      icon={look?.icon ?? 'folder'}
                      {...(look ? { colorKey: look.key } : {})}
                      size="sm"
                    />
                    <Link
                      className="history-label"
                      href={drill({ categoryIds: [line.categoryId] })}
                    >
                      {categoryName(line.categoryId)}
                    </Link>
                    <span className="history-delta">
                      <AmountText money={money(line.netMinor)} />
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {view.byPerson && (
          <div className="card" data-testid="ev-dash-by-person">
            <h2 className="card-title">{t('event.byPerson')}</h2>
            <ul className="history">
              {view.byPerson.rows.map((row) => (
                <li key={row.personId} className="history-item" data-testid="ev-dash-person">
                  <Link className="history-label" href={drill({ forPersonIds: [row.personId] })}>
                    {personDisplayName(row.name, row.isSelf, language)}
                    {row.archived && ` (${t('family.archived')})`}
                  </Link>
                  <span className="history-delta">
                    <AmountText money={money(row.figures.netMinor)} />
                  </span>
                </li>
              ))}
              <li className="history-item" data-testid="ev-dash-person-none">
                <Link className="history-label" href={drill({ forNotAttributed: true })}>
                  {t('family.notAttributed')}
                </Link>
                <span className="history-delta">
                  <AmountText money={money(view.byPerson.notAttributed.netMinor)} />
                </span>
              </li>
              {view.byPerson.unallocated.netMinor !== 0 && (
                <li className="history-item" data-testid="ev-dash-person-unallocated">
                  <span className="history-label">{t('family.unallocated')}</span>
                  <span className="history-delta">
                    <AmountText money={money(view.byPerson.unallocated.netMinor)} />
                  </span>
                </li>
              )}
            </ul>
            <p className="hint">{t('family.reconcile')}</p>
          </div>
        )}
      </div>
    </>
  );
}

/** S25 (EP-061): events and trips compared in one currency. */
export function EventOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [filters, setFilters] = useDashboardFilters('eventOverview', EVENTS_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['dashboard', 'events', filters.range, filters.currency],
    queryFn: () =>
      eventsDashboard(deps, active, { range: filters.range, currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <section className="screen screen-wide" data-screen-id="S25" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S25')}
      </h1>
      <ConflictBanner />
      <p className="hint">{t('evDash.hint')}</p>
      <DashboardFilterBar
        idPrefix="ev-dash"
        filters={filters}
        onChange={setFilters}
        ranges={RANGES}
        rangeLabel={t('debtDash.period')}
        rangeText={(r) => t(`evDash.range.${r}`)}
        period={data?.period ?? null}
        currencies={data?.currencies ?? []}
        currency={data?.currency ?? null}
        currencyLabel={t('debtDash.currency')}
        applyLabel={t('debtDash.apply')}
        applyClassName="actions actions-start"
        controlsShown={data !== undefined && data !== null}
      />
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <div className="card" data-testid="ev-dash-empty">
          <EmptyState
            icon="event"
            title={t('evDash.empty')}
            action={
              <Link className="button-primary link-button" href={eventsHref}>
                {t('evDash.openEvents')}
              </Link>
            }
          />
        </div>
      ) : (
        <EventsView view={data} />
      )}
    </section>
  );
}
