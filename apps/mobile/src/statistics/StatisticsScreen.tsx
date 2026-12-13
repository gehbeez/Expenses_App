import {
  drillDownFilter,
  expenseHistoryTypes,
  incomeHistoryTypes,
  historyFilterToParams,
  statisticsView,
  type StatisticsQuery,
  type StatisticsRange,
} from '@expense-planner/application';
import { type CurrencyCode, type HistoryFilter } from '@expense-planner/contracts';
import type { MainCategoryTotal, TrendUnit } from '@expense-planner/domain';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatLocalDate,
  formatShortDate,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import {
  FinancialTrendChart,
  SpendingDonutChart,
  type ChartSlice,
} from '../components/premium.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { Screen } from '../components/Screen.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { IncomeReturnLines, RefundLines } from '../refunds/RefundLines.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';

const RANGES = ['thisMonth', 'last3Months', 'thisYear', 'custom'] as const;
const UNITS: readonly TrendUnit[] = ['day', 'week', 'month'];

/** S10 statistics (EP-014) on the More stack; same use case and rules as the web. */
export function StatisticsScreen() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState<StatisticsQuery>({
    range: { kind: 'thisMonth' },
    currency: null,
    walletIds: [],
    categoryIds: [],
    unit: 'day',
  });
  const [showFilters, setShowFilters] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const view = useQuery({
    queryKey: ['dashboard', 'statistics', query],
    queryFn: () => statisticsView(deps, active, query),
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
  const open = (f: Partial<HistoryFilter>) => {
    if (!s) return;
    router.push({
      pathname: '/transactions',
      params: historyFilterToParams({
        ...drillDownFilter(s.period, s.currency),
        walletIds: query.walletIds,
        categoryIds: query.categoryIds,
        tagIds: query.tagIds ?? [],
        eventIds: query.eventIds ?? [],
        ...f,
      }),
    });
  };
  const muted = { color: colors.textMuted };
  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const ranking = (title: string, totals: MainCategoryTotal[], kind: 'income' | 'expense') => {
    const top = Math.max(1, ...totals.map((c) => c.totalMinor));
    const nameOf = (id: string) => view.data?.categoryNames[id] ?? '';
    const typesOf = (k: 'income' | 'expense') =>
      k === 'expense'
        ? expenseHistoryTypes(s?.refundsMinor ?? 0)
        : incomeHistoryTypes(s?.incomeReturnsMinor ?? 0);
    return (
      <View testID={`ranking-${kind}`}>
        <Card title={title}>
          {totals.length === 0 ? (
            <Text style={muted}>{t('stats.none')}</Text>
          ) : (
            totals.map((c) => (
              <Pressable
                key={c.categoryId}
                accessibilityRole="link"
                testID={`ranking-${kind}-${nameOf(c.categoryId)}`}
                onPress={() => open({ types: typesOf(kind), categoryIds: [c.categoryId] })}
                style={styles.barRow}
              >
                <View style={styles.inline}>
                  <Text style={{ color: colors.text, flexShrink: 1 }}>{nameOf(c.categoryId)}</Text>
                  <Text style={{ color: colors.text }}>{text(c.totalMinor)}</Text>
                </View>
                {c.totalMinor > 0 && (
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={[
                      styles.bar,
                      {
                        backgroundColor: kind === 'income' ? colors.income : colors.expense,
                        width: `${Math.max(1, Math.round((c.totalMinor / top) * 100))}%`,
                      },
                    ]}
                  />
                )}
                {c.subcategories.length > 0 && c.directMinor !== 0 && (
                  <View style={[styles.inline, styles.sub]}>
                    <Text style={muted}>{t('home.direct', { name: nameOf(c.categoryId) })}</Text>
                    <Text style={muted}>{text(c.directMinor)}</Text>
                  </View>
                )}
                {c.subcategories.map((sub) => (
                  <View key={sub.categoryId} style={[styles.inline, styles.sub]}>
                    <Text style={muted}>{nameOf(sub.categoryId)}</Text>
                    <Text style={muted}>{text(sub.totalMinor)}</Text>
                  </View>
                ))}
              </Pressable>
            ))
          )}
        </Card>
      </View>
    );
  };

  return (
    <Screen title={t('screen.S10')} testID="screen-S10">
      <ConflictBanner />
      <IncompleteNotice count={view.data?.unreadable} />
      <ChoiceList
        label={t('home.period')}
        choices={RANGES.map((r) => ({ value: r, label: t(`stats.range.${r}`) }))}
        value={query.range.kind}
        onChange={(v) => {
          const kind = v as StatisticsRange['kind'];
          if (kind === 'custom' && s) {
            setFrom(s.period.from);
            setTo(s.period.to);
            set({ range: { kind, period: s.period } });
          } else if (kind !== 'custom') set({ range: { kind } });
        }}
        testID="stats-range"
      />
      {query.range.kind === 'custom' && (
        <View>
          <DateField label={t('filter.from')} value={from} onChange={setFrom} testID="stats-from" />
          <DateField label={t('filter.to')} value={to} onChange={setTo} testID="stats-to" />
          {from > to && (
            <AlertText style={{ color: colors.expense }}>{t('home.error.dates')}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('home.apply')}
              disabled={!from || !to || from > to}
              onPress={() => set({ range: { kind: 'custom', period: { from, to } } })}
            />
          </View>
        </View>
      )}
      <ChoiceList
        label={t('stats.unit')}
        choices={UNITS.map((u) => ({ value: u, label: t(`stats.unit.${u}`) }))}
        value={query.unit}
        onChange={(v) => set({ unit: v as TrendUnit })}
        testID="stats-unit"
      />
      {view.data && view.data.currencies.length > 1 && (
        <ChoiceList
          label={t('home.currency')}
          choices={view.data.currencies.map((c) => ({ value: c, label: c }))}
          value={s?.currency ?? ''}
          onChange={(c) => set({ currency: c as CurrencyCode })}
          testID="stats-currency"
        />
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('txlist.filters')}
          onPress={() => setShowFilters(!showFilters)}
          testID="stats-filters"
        />
      </View>
      {showFilters && view.data && (
        <View>
          <CheckList
            label={t('filter.wallets')}
            items={view.data.wallets.map((w) => ({ value: w.id, label: w.name }))}
            selected={query.walletIds}
            onToggle={(id) => set({ walletIds: toggle(query.walletIds, id) })}
            testID="stats-wallet"
          />
          <CheckList
            label={t('filter.categories')}
            items={view.data.categories.map((c) => ({ value: c.id, label: c.name }))}
            selected={query.categoryIds}
            onToggle={(id) => set({ categoryIds: toggle(query.categoryIds, id) })}
            testID="stats-category"
          />
          {view.data.tags.length > 0 && (
            <CheckList
              label={t('filter.tags')}
              items={view.data.tags.map((o) => ({ value: o.id, label: o.name }))}
              selected={query.tagIds ?? []}
              onToggle={(id) => set({ tagIds: toggle(query.tagIds ?? [], id) })}
              testID="stats-tag"
            />
          )}
          {view.data.events.length > 0 && (
            <CheckList
              label={t('filter.events')}
              items={view.data.events.map((o) => ({ value: o.id, label: o.name }))}
              selected={query.eventIds ?? []}
              onToggle={(id) => set({ eventIds: toggle(query.eventIds ?? [], id) })}
              testID="stats-event"
            />
          )}
        </View>
      )}

      {view.isPending ? (
        <Text style={muted}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : s === null ? (
        <Card>
          <Text style={muted}>{t('stats.noWallets')}</Text>
        </Card>
      ) : (
        <>
          <Text style={[styles.caption, muted]}>
            {formatLocalDate(s.period.from, language)} – {formatLocalDate(s.period.to, language)} ·{' '}
            {t('stats.currencyNote', { currency: s.currency })}
          </Text>
          <View style={styles.tiles}>
            <Pressable
              accessibilityRole="link"
              testID="stats-income"
              onPress={() => open({ types: incomeHistoryTypes(s.incomeReturnsMinor) })}
              style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Text style={[styles.caption, muted]}>
                {t(s.incomeReturnsMinor > 0 ? 'report.netIncome' : 'stats.income')}
              </Text>
              <AmountText
                money={{ currency: s.currency, amountMinor: s.incomeMinor }}
                kind="income"
              />
              <IncomeReturnLines
                currency={s.currency}
                grossMinor={s.grossIncomeMinor}
                returnedMinor={s.incomeReturnsMinor}
              />
            </Pressable>
            <Pressable
              accessibilityRole="link"
              testID="stats-expense"
              onPress={() => open({ types: expenseHistoryTypes(s.refundsMinor) })}
              style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Text style={[styles.caption, muted]}>
                {t(s.refundsMinor > 0 ? 'report.net' : 'stats.expense')}
              </Text>
              <AmountText
                money={{ currency: s.currency, amountMinor: s.expenseMinor }}
                kind="expense"
              />
              <RefundLines
                currency={s.currency}
                grossMinor={s.grossExpenseMinor}
                refundsMinor={s.refundsMinor}
              />
            </Pressable>
            <View
              style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Text style={[styles.caption, muted]}>{t('stats.net')}</Text>
              <AmountText money={{ currency: s.currency, amountMinor: s.netMinor }} />
            </View>
          </View>
          <Card>
            {s.coverage && s.daily && s.monthly ? (
              <>
                <Text style={{ color: colors.text }} testID="avg-daily">
                  {`${t('stats.dailyAvg')}: ${t('stats.expense')} ${text(s.daily.expenseMinor)} · ${t('stats.income')} ${text(s.daily.incomeMinor)}`}
                </Text>
                <Text style={{ color: colors.text }} testID="avg-monthly">
                  {`${t('stats.monthlyAvg')}: ${t('stats.expense')} ${text(s.monthly.expenseMinor)} · ${t('stats.income')} ${text(s.monthly.incomeMinor)}`}
                </Text>
                <Text style={[styles.caption, muted]}>
                  {t('stats.coverage', {
                    from: formatLocalDate(s.coverage.from, language),
                    to: formatLocalDate(s.coverage.to, language),
                  })}
                </Text>
              </>
            ) : (
              <Text style={muted}>{t('stats.noCoverage')}</Text>
            )}
          </Card>
          {/* D3: charts above the ranking and trend lists, which stay as their text form. */}
          {s.expense.some((c) => c.totalMinor > 0) && (
            <View testID="stats-donut">
              <Card>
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
              </Card>
            </View>
          )}
          {s.buckets.length > 0 && (
            <View testID="stats-trend-chart">
              <Card>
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
              </Card>
            </View>
          )}
          {ranking(t('stats.expenseRanking'), s.expense, 'expense')}
          {ranking(t('stats.incomeRanking'), s.income, 'income')}
          {s.buckets.length > 0 && (
            <Card title={t('home.trend')}>
              {s.buckets.map((b) => (
                <Pressable
                  key={b.from}
                  accessibilityRole="link"
                  onPress={() => open({ from: b.from, to: b.to })}
                  style={styles.trendRow}
                >
                  <Text style={[styles.caption, { color: colors.text }]}>
                    {t('home.bucket', {
                      date:
                        b.from === b.to
                          ? formatLocalDate(b.from, language)
                          : `${formatLocalDate(b.from, language)} – ${formatLocalDate(b.to, language)}`,
                      income: text(b.incomeMinor),
                      expense: text(b.expenseMinor),
                    })}
                  </Text>
                </Pressable>
              ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: {
    fontSize: TYPE.caption.size,
    lineHeight: TYPE.caption.lineHeight,
    marginTop: SPACE.xs,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  tiles: { gap: SPACE.sm, marginTop: SPACE.md },
  tile: {
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: SPACE.xs,
  },
  barRow: { minHeight: 48, justifyContent: 'center', gap: 4 },
  bar: { height: 8, borderRadius: RADIUS.pill },
  inline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  sub: { marginStart: SPACE.lg },
  trendRow: { minHeight: 44, justifyContent: 'center' },
});
