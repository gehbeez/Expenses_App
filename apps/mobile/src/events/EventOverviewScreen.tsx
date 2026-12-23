// EP-061 (S25; Release 2 plan, D6): the Events & Trips dashboard on Android, as on web. Read
// only. Each event's figures are its own S29 figures, in one currency, net of refunds; the totals
// add them up, and an expense is in at most one event, so nothing counts twice. Spending by person
// (F-10.04) adds up to the net; every figure opens S03 on the records it counts.
import {
  EVENTS_DASHBOARD_RULES,
  eventsDashboard,
  historyFilterOptions,
  historyFilterToParams,
  type EventsDashboard,
} from '@expense-planner/application';
import type { HistoryFilter, Money } from '@expense-planner/contracts';
import { SPACE, TYPE, formatBasisPoints, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { DashboardFilterBar } from '../components/DashboardFilterBar.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import {
  BalanceLines,
  CategoryIcon,
  EmptyState,
  PremiumBalanceCard,
} from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { BudgetBar, useEventDates } from './EventScreens.tsx';
import { eventRoute, eventsRoute } from './parts.ts';

const RANGES = [...EVENTS_DASHBOARD_RULES.ranges, 'custom' as const];

const historyRoute = (filter: HistoryFilter) => ({
  pathname: '/transactions' as const,
  params: historyFilterToParams(filter),
});

function EventsView({ view }: { view: EventsDashboard }) {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const datesOf = useEventDates();
  const looks = useCategoryLooks();
  const names = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const categoryName = (id: string) =>
    names.data?.categories.expense.find((c) => c.id === id)?.name ?? t('txlist.noCategory');
  const money = (amountMinor: number): Money => ({ currency: view.currency, amountMinor });
  const drill = (more: Partial<HistoryFilter>) =>
    router.push(historyRoute({ ...view.drill, ...more }));
  const { total } = view;
  const lines = [
    ...(total.refundsMinor > 0
      ? [
          { label: t('event.gross'), money: money(total.grossMinor), testID: 'ev-dash-gross' },
          {
            label: t('event.refunds'),
            money: money(total.refundsMinor),
            testID: 'ev-dash-refunds',
          },
        ]
      : []),
    ...(view.incomeMinor > 0
      ? [{ label: t('event.income'), money: money(view.incomeMinor), testID: 'ev-dash-income' }]
      : []),
  ];
  return (
    <>
      <PremiumBalanceCard
        label={t('evDash.total')}
        money={money(total.netMinor)}
        period={t('evDash.eventsCount', { count: String(view.rows.length) })}
        icon="event"
        amountTestID="ev-dash-net"
      >
        {lines.length > 0 && <BalanceLines lines={lines} />}
      </PremiumBalanceCard>
      {view.rows.length > 0 && (
        <Button
          label={t('evDash.seeAll')}
          kind="secondary"
          onPress={() => drill({})}
          testID="ev-dash-see-all"
        />
      )}

      <Card title={t('evDash.events')}>
        {view.rows.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('evDash.noneInPeriod')}</Text>
        ) : (
          view.rows.map((row) => (
            <RecordRow
              key={row.event.id}
              icon={<CategoryIcon icon="event" />}
              title={row.event.name}
              meta={[
                row.archived ? `${datesOf(row.event)} · ${t('ds.archived')}` : datesOf(row.event),
                ...(row.topCategories.length > 0
                  ? [
                      row.topCategories
                        .map((c) =>
                          c.shareBp === null
                            ? categoryName(c.categoryId)
                            : `${categoryName(c.categoryId)} ${formatBasisPoints(c.shareBp)}`,
                        )
                        .join(' · '),
                    ]
                  : []),
              ]}
              amount={
                <View testID="ev-dash-event-net">
                  {row.flow.grossMinor === 0 && row.flow.refundsMinor === 0 ? (
                    <Text style={[styles.caption, { color: colors.textMuted }]}>
                      {t('evDash.noSpending', { currency: view.currency })}
                    </Text>
                  ) : (
                    <AmountText money={money(row.flow.netMinor)} />
                  )}
                </View>
              }
              onPress={() => router.push(eventRoute(row.event.id))}
              testID="ev-dash-event"
            >
              <BudgetBar name={row.event.name} budget={row.budget} />
              {(row.flow.grossMinor !== 0 || row.flow.refundsMinor !== 0) && (
                <Button
                  label={t('evDash.seeAll')}
                  kind="secondary"
                  size="compact"
                  onPress={() => drill({ eventIds: [row.event.id] })}
                  testID="ev-dash-event-records"
                />
              )}
            </RecordRow>
          ))
        )}
      </Card>

      {view.byCategory.length > 0 && (
        <View testID="ev-dash-categories">
          <Card title={t('event.byCategory')}>
            {view.byCategory.map((line) => {
              const look = looks.get(line.categoryId);
              return (
                <Pressable
                  key={line.categoryId}
                  accessibilityRole="link"
                  onPress={() => drill({ categoryIds: [line.categoryId] })}
                  style={styles.line}
                  testID="ev-dash-category"
                >
                  <CategoryIcon
                    icon={look?.icon ?? 'folder'}
                    {...(look ? { colorKey: look.key } : {})}
                    size={32}
                  />
                  <Text style={[styles.title, { color: colors.text }]}>
                    {categoryName(line.categoryId)}
                  </Text>
                  <AmountText money={money(line.netMinor)} />
                </Pressable>
              );
            })}
          </Card>
        </View>
      )}

      {view.byPerson && (
        <View testID="ev-dash-by-person">
          <Card title={t('event.byPerson')}>
            {view.byPerson.rows.map((row) => (
              <Pressable
                key={row.personId}
                accessibilityRole="link"
                onPress={() => drill({ forPersonIds: [row.personId] })}
                style={styles.line}
                testID={`ev-dash-person-${row.name}`}
              >
                <Text style={[styles.title, { color: colors.text }]}>
                  {`${personDisplayName(row.name, row.isSelf, language)}${
                    row.archived ? ` (${t('family.archived')})` : ''
                  }`}
                </Text>
                <AmountText money={money(row.figures.netMinor)} />
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="link"
              onPress={() => drill({ forNotAttributed: true })}
              style={styles.line}
              testID="ev-dash-person-none"
            >
              <Text style={[styles.title, { color: colors.text }]}>
                {t('family.notAttributed')}
              </Text>
              <AmountText money={money(view.byPerson.notAttributed.netMinor)} />
            </Pressable>
            {view.byPerson.unallocated.netMinor !== 0 && (
              <View style={styles.line} testID="ev-dash-person-unallocated">
                <Text style={[styles.title, { color: colors.text }]}>
                  {t('family.unallocated')}
                </Text>
                <AmountText money={money(view.byPerson.unallocated.netMinor)} />
              </View>
            )}
            <Text style={{ color: colors.textMuted }}>{t('family.reconcile')}</Text>
          </Card>
        </View>
      )}
    </>
  );
}

/** S25 (EP-061) on the More stack: events and trips compared in one currency. */
export function EventOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [filters, setFilters] = useDashboardFilters(EVENTS_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['dashboard', 'events', filters.range, filters.currency],
    queryFn: () =>
      eventsDashboard(deps, active, { range: filters.range, currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <Screen title={t('screen.S25')} testID="screen-S25">
      <ConflictBanner />
      <Text style={{ color: colors.textMuted }}>{t('evDash.hint')}</Text>
      <DashboardFilterBar
        testIdPrefix="ev-dash"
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
        applyTestID="ev-dash-apply"
        controlsShown={data !== undefined && data !== null}
      />
      {view.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <View testID="ev-dash-empty">
          <EmptyState
            icon="event"
            title={t('evDash.empty')}
            action={
              <Button label={t('evDash.openEvents')} onPress={() => router.push(eventsRoute)} />
            }
          />
        </View>
      ) : (
        <EventsView view={data} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 48,
  },
  title: { flex: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
