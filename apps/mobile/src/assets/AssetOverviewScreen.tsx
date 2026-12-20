// S23 Assets dashboard (EP-059; ADR-019, ADR-023, ADR-029) on Android, as on web. A view only:
// it posts nothing. Your ownership value leads, the full value beside it, both as of the
// period's end; linked income and costs, and gains on sales, follow on their own cards, never
// added together or to the values. Upcoming recurring costs are a forecast and count nowhere.
import {
  ASSET_DASHBOARD_RANGES,
  assetDashboard,
  historyFilterToParams,
  type AssetDashboard,
  type AssetDashboardQuery,
  type AssetDashboardRow,
} from '@expense-planner/application';
import type { CurrencyCode, HistoryFilter, Money } from '@expense-planner/contracts';
import { formatBasisPoints } from '@expense-planner/domain';
import { RADIUS, SPACE, TYPE, formatLocalDate } from '@expense-planner/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import {
  BalanceLines,
  EmptyState,
  PremiumBalanceCard,
  TransactionListItem,
} from '../components/premium.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ruleRoute } from '../recurring/parts.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { assetEditRoute, assetRoute, assetsRoute } from './parts.ts';

type RangeKind = AssetDashboardQuery['range']['kind'];
const RANGES = [...ASSET_DASHBOARD_RANGES, 'custom'] as const;

export function AssetOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState<AssetDashboardQuery>({
    range: { kind: 'thisMonth' },
    currency: null,
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const view = useQuery({
    queryKey: ['assets', 'overview', query],
    queryFn: () => assetDashboard(deps, active, query),
    placeholderData: keepPreviousData,
  });
  const data = view.data;
  return (
    <Screen title={t('screen.S23')} testID="screen-S23">
      <ConflictBanner />
      <IncompleteNotice count={data?.unreadable} />
      {data && (
        <ChoiceList
          label={t('debtDash.period')}
          choices={RANGES.map((r) => ({ value: r, label: t(`debtDash.range.${r}`) }))}
          value={query.range.kind}
          onChange={(v) => {
            const kind = v as RangeKind;
            if (kind === 'custom') {
              const period = data.query.period;
              setFrom(period.from);
              setTo(period.to);
              setQuery((q) => ({ ...q, range: { kind, period } }));
            } else setQuery((q) => ({ ...q, range: { kind } }));
          }}
          testID="asset-dash-range"
        />
      )}
      {query.range.kind === 'custom' && (
        <View>
          <DateField
            label={t('filter.from')}
            value={from}
            onChange={setFrom}
            testID="asset-dash-from"
          />
          <DateField label={t('filter.to')} value={to} onChange={setTo} testID="asset-dash-to" />
          {from > to && (
            <AlertText style={{ color: colors.expense }}>{t('home.error.dates')}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('debtDash.apply')}
              disabled={!from || !to || from > to}
              onPress={() =>
                setQuery((q) => ({ ...q, range: { kind: 'custom', period: { from, to } } }))
              }
              testID="asset-dash-apply"
            />
          </View>
        </View>
      )}
      {data && data.currencies.length > 1 && (
        <ChoiceList
          label={t('debtDash.currency')}
          choices={data.currencies.map((c) => ({ value: c, label: c }))}
          value={data.query.currency}
          onChange={(c) => setQuery((q) => ({ ...q, currency: c as CurrencyCode }))}
          testID="asset-dash-currency"
        />
      )}
      {view.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data ? (
        <OverviewBody data={data} />
      ) : (
        <View testID="asset-dash-empty">
          <EmptyState
            icon="gem"
            title={t('assetDash.empty')}
            action={
              <Button
                label={t('asset.add')}
                onPress={() => router.push(assetEditRoute())}
                testID="asset-dash-add"
              />
            }
          />
        </View>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('assetDash.allAssets')}
          onPress={() => router.push(assetsRoute)}
          testID="asset-dash-all"
        />
      </View>
    </Screen>
  );
}

function Panel({
  title,
  testID,
  children,
}: {
  title: string;
  testID: string;
  children: React.ReactNode;
}) {
  const colors = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Line({ label, money, testID }: { label: string; money: Money; testID?: string }) {
  const colors = useTheme();
  return (
    <View style={styles.inline} {...(testID ? { testID } : {})}>
      <Text style={[styles.flex, { color: colors.textMuted }]}>{label}</Text>
      <AmountText money={money} size="label" />
    </View>
  );
}

function Hint({ children, testID }: { children: string; testID?: string }) {
  const colors = useTheme();
  return (
    <Text style={[styles.caption, { color: colors.textMuted }]} {...(testID ? { testID } : {})}>
      {children}
    </Text>
  );
}

function OverviewBody({ data }: { data: AssetDashboard }) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const large = useWindowDimensions().fontScale >= 1.3;
  const { currency, period, asOf } = data.query;
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const date = (d: string) => formatLocalDate(d, language);
  const drill = (filter: HistoryFilter) => () =>
    router.push({ pathname: '/transactions', params: historyFilterToParams(filter) });
  const { held, operating, sales, upcoming } = data;
  const maxKind = Math.max(1, ...data.byKind.map((k) => k.shareMinor));
  const lines: { label: string; money: Money; testID?: string }[] = [
    { label: t('assetDash.fullValue'), money: money(held.valueMinor), testID: 'asset-dash-value' },
    { label: t('assetDash.cost'), money: money(held.costMinor), testID: 'asset-dash-cost' },
  ];
  if (held.unrealizedGainMinor !== null) {
    lines.push({
      label: t(held.unrealizedGainMinor < 0 ? 'asset.unrealizedLoss' : 'asset.unrealizedGain'),
      money: money(held.unrealizedGainMinor),
      testID: 'asset-dash-unrealized',
    });
  }
  return (
    <>
      {/* Your ownership value first; the full value beside it, both estimates (ADR-023). */}
      <View testID="asset-dash-held" style={styles.owed}>
        <PremiumBalanceCard
          label={t('assetDash.yourValue')}
          money={money(held.shareMinor)}
          period={`${t('assetDash.asOf', { date: date(asOf) })} · ${t('assetDash.heldCount', {
            count: String(held.count),
          })}`}
          icon="gem"
          compact={large}
          amountTestID="asset-dash-share"
        >
          <BalanceLines lines={lines} />
        </PremiumBalanceCard>
      </View>
      {held.unknownCostCount > 0 && (
        <Hint testID="asset-dash-unknown-cost">
          {held.unrealizedGainMinor === null
            ? t('assetDash.noKnownCost')
            : t('assetDash.unknownCost', { count: String(held.unknownCostCount) })}
        </Hint>
      )}

      {data.byKind.length > 0 && (
        <Panel title={t('assetDash.byKind')} testID="asset-dash-kinds">
          <Hint>{t('assetDash.byKind.hint')}</Hint>
          {/* Values are never negative, so bars are safe; each beside its own figure. */}
          {data.byKind.map((k) => (
            <View key={k.kind} style={styles.part} testID={`asset-dash-kind-${k.kind}`}>
              <Line
                label={`${t(`asset.kind.${k.kind}`)} (${t('assetDash.kindCount', {
                  count: String(k.count),
                })})`}
                money={money(k.shareMinor)}
              />
              <View
                importantForAccessibility="no-hide-descendants"
                style={[styles.meter, { backgroundColor: colors.border }]}
              >
                <View
                  style={{
                    width: `${Math.round((k.shareMinor / maxKind) * 100)}%`,
                    height: '100%',
                    backgroundColor: colors.income,
                  }}
                />
              </View>
            </View>
          ))}
        </Panel>
      )}

      <Panel title={t('assetDash.upcoming')} testID="asset-dash-upcoming">
        <Hint>{t('assetDash.upcoming.hint')}</Hint>
        {upcoming.rows.length === 0 ? (
          <Hint testID="asset-dash-upcoming-none">{t('assetDash.upcoming.none')}</Hint>
        ) : (
          <>
            {upcoming.rows.map((row) => (
              <TransactionListItem
                key={row.key}
                testID="asset-dash-upcoming-row"
                icon="recurring"
                title={row.title}
                meta={`${date(row.date)} · ${row.assetName}`}
                money={money(row.amountMinor)}
                kind="expense"
                onPress={() => router.push(ruleRoute(row.ruleId))}
              />
            ))}
            <Line
              label={t('assetDash.upcoming.total')}
              money={money(upcoming.totalMinor)}
              testID="asset-dash-upcoming-total"
            />
          </>
        )}
      </Panel>

      <Text
        accessibilityRole="header"
        style={[styles.section, { color: colors.text }]}
        testID="asset-dash-period"
      >
        {t('assetDash.inPeriod')}
      </Text>
      <Hint>{`${date(period.from)} – ${date(period.to)}. ${t('assetDash.inPeriod.note')}`}</Hint>

      <Panel title={t('assetDash.operating')} testID="asset-dash-operating">
        <View testID="asset-dash-net">
          <AmountText money={money(operating.netMinor)} size="amount" />
        </View>
        <Hint>{`${t('assetDash.net')}. ${t('assetDash.operating.hint')}`}</Hint>
        <Line
          label={t('assetDash.income')}
          money={money(operating.income.grossMinor)}
          testID="asset-dash-income"
        />
        {operating.income.backMinor > 0 && (
          <Line
            label={t('assetDash.incomeReturned')}
            money={money(-operating.income.backMinor)}
            testID="asset-dash-income-returned"
          />
        )}
        <Line
          label={t('assetDash.costs')}
          money={money(operating.expenses.grossMinor)}
          testID="asset-dash-costs"
        />
        {operating.expenses.backMinor > 0 && (
          <Line
            label={t('assetDash.refunds')}
            money={money(-operating.expenses.backMinor)}
            testID="asset-dash-refunds"
          />
        )}
        <View style={styles.actions}>
          <Button
            kind="secondary"
            size="compact"
            label={t('assetDash.seeIncome')}
            onPress={drill(data.drill.income)}
            testID="asset-dash-income-link"
          />
          <Button
            kind="secondary"
            size="compact"
            label={t('assetDash.seeCosts')}
            onPress={drill(data.drill.expenses)}
            testID="asset-dash-costs-link"
          />
        </View>
      </Panel>

      <Panel title={t('assetDash.sales')} testID="asset-dash-sales">
        <Hint>{t('assetDash.sales.hint')}</Hint>
        {sales.lines.length === 0 ? (
          <Hint testID="asset-dash-sales-none">{t('assetDash.sales.none')}</Hint>
        ) : (
          <>
            {sales.gainMinor !== null && (
              <Line
                label={t('assetDash.sales.total')}
                money={money(sales.gainMinor)}
                testID="asset-dash-realized"
              />
            )}
            {sales.unknownCostCount > 0 && (
              <Hint testID="asset-dash-sales-unknown">
                {t('assetDash.sales.unknown', { count: String(sales.unknownCostCount) })}
              </Hint>
            )}
            {sales.lines.map((line) => (
              <View key={line.key} style={styles.row} testID="asset-dash-sale">
                <View style={styles.inline}>
                  <Button
                    kind="secondary"
                    size="compact"
                    label={line.name}
                    onPress={() => router.push(assetRoute(line.assetId))}
                  />
                  {line.gainMinor === null ? (
                    <Text style={{ color: colors.textMuted }}>{t('asset.costUnavailable')}</Text>
                  ) : (
                    <AmountText money={money(line.gainMinor)} size="label" />
                  )}
                </View>
                <View style={styles.inline}>
                  <Text style={[styles.flex, styles.caption, { color: colors.textMuted }]}>
                    {`${t(`assetDash.sale.${line.kind}`)} · ${date(line.date)} · ${t(
                      'assetDash.proceeds',
                    )}`}
                  </Text>
                  <AmountText money={money(line.proceedsMinor)} size="label" />
                </View>
              </View>
            ))}
          </>
        )}
      </Panel>

      <Panel title={t('assetDash.assets')} testID="asset-dash-assets">
        {data.assets.length === 0 ? (
          <Hint>{t('assetDash.assets.none')}</Hint>
        ) : (
          data.assets.map((row) => <AssetRowView key={row.assetId} row={row} currency={currency} />)
        )}
      </Panel>
    </>
  );
}

function AssetRowView({ row, currency }: { row: AssetDashboardRow; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const valued = formatLocalDate(row.valuedOn, language);
  return (
    <View testID={`asset-dash-row-${row.name}`} style={styles.row}>
      <View style={styles.inline}>
        <Button
          kind="secondary"
          size="compact"
          label={row.name}
          onPress={() => router.push(assetRoute(row.assetId))}
          testID={`asset-dash-open-${row.name}`}
        />
        <AmountText money={money(row.shareMinor)} size="label" />
      </View>
      <View style={styles.inline}>
        <Text style={[styles.flex, styles.caption, { color: colors.textMuted }]}>
          {`${t('asset.yourShare', { percent: formatBasisPoints(row.basisPoints) })} · ${t(
            'assetDash.fullValue',
          )}`}
        </Text>
        <AmountText money={money(row.valueMinor)} size="label" />
      </View>
      <View style={styles.inline}>
        <Text style={[styles.flex, styles.caption, { color: colors.textMuted }]}>
          {row.valuedBy === 'valuation'
            ? t('assetDash.valued', { date: valued })
            : t(`assetDash.valuedBy.${row.valuedBy}`, { date: valued })}
        </Text>
      </View>
      {row.unrealizedGainMinor === null ? (
        <Text
          style={[styles.caption, { color: colors.textMuted }]}
          testID={`asset-dash-row-gain-${row.name}`}
        >
          {t('asset.costUnavailable')}
        </Text>
      ) : (
        <View style={styles.inline} testID={`asset-dash-row-gain-${row.name}`}>
          <Text style={[styles.flex, styles.caption, { color: colors.textMuted }]}>
            {t(row.unrealizedGainMinor < 0 ? 'asset.unrealizedLoss' : 'asset.unrealizedGain')}
          </Text>
          <AmountText money={money(row.unrealizedGainMinor)} size="label" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.sm,
  },
  owed: { marginTop: SPACE.md },
  title: { fontSize: TYPE.label.size, fontWeight: '700' },
  section: { marginTop: SPACE.lg, fontSize: TYPE.title.size, fontWeight: '700' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  flex: { flexShrink: 1 },
  part: { gap: SPACE.xs },
  row: { gap: SPACE.xs, marginTop: SPACE.sm },
  meter: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
});
