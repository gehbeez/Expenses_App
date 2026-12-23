// EP-062 (S26; Release 2 plan, D7): price analytics on Android, as on web. Read only. Prices come
// from confirmed receipts (ADR-053), as on S32, and each card compares one product in one currency
// and comparable unit: nothing is converted between currencies or between units of different
// measures.
import {
  CURRENCY_DASHBOARD_RULES,
  priceDashboard,
  type PriceDashboardRow,
} from '@expense-planner/application';
import type { CurrencyCode, Money } from '@expense-planner/contracts';
import { SPACE, TYPE, formatLocalDate, unitLabel, unitPriceText } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { EmptyState, FinancialTrendChart } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { merchantRoute, productRoute, productsRoute } from './parts.ts';

function PriceCard({ row }: { row: PriceDashboardRow }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const { product, group } = row;
  const money = (amountMinor: number): Money => ({ currency: group.currency, amountMinor });
  const per = (amountMinor: number) =>
    unitPriceText(money(amountMinor), group.displayUnit, language);
  const date = (d: string) => formatLocalDate(d, language, dates);
  const title =
    group.displayUnit === null
      ? product.name
      : `${product.name} · ${unitLabel(group.displayUnit, language)}`;
  const fact = (label: string, value: string, testID: string) => (
    <View style={styles.fact} testID={testID}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      <Text style={{ color: colors.text }}>{value}</Text>
    </View>
  );
  return (
    <View testID="price-dash-row">
      <Card title={title}>
        {fact(
          t('product.latest'),
          `${per(group.latest.perUnitMinor)} · ${date(group.latest.date)}`,
          'price-dash-latest',
        )}
        {fact(
          t('product.lowest'),
          `${per(group.lowest.perUnitMinor)} · ${date(group.lowest.date)}`,
          'price-dash-lowest',
        )}
        {group.changeMinor !== null &&
          fact(
            t('product.change'),
            group.changeMinor === 0
              ? t('product.change.none')
              : t(group.changeMinor > 0 ? 'product.change.up' : 'product.change.down', {
                  amount: per(Math.abs(group.changeMinor)),
                }),
            'price-dash-change',
          )}
        {group.points.length > 1 && (
          <FinancialTrendChart
            title={t('priceDash.trend')}
            points={group.points.map((p, i) => ({
              key: `${p.receiptId}-${i}`,
              label: date(p.date),
              money: money(p.perUnitMinor),
            }))}
          />
        )}
        <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
          {t('priceDash.byMerchant')}
        </Text>
        {row.merchants.map((m) => {
          const body = (
            <>
              <View style={styles.line}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {m.merchantName ?? t('product.noMerchant')}
                </Text>
                <Text style={{ color: colors.text }} testID="price-dash-merchant-lowest">
                  {per(m.lowest.perUnitMinor)}
                </Text>
              </View>
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {`${t('priceDash.merchantLatest', { price: per(m.latest.perUnitMinor) })} · ${t(
                  'priceDash.purchases',
                  { count: String(m.count) },
                )}`}
              </Text>
            </>
          );
          return m.merchantId !== null ? (
            <Pressable
              key={m.merchantId}
              accessibilityRole="link"
              onPress={() => router.push(merchantRoute(m.merchantId as string))}
              style={styles.merchant}
              testID={`price-dash-merchant-${m.merchantName ?? ''}`}
            >
              {body}
            </Pressable>
          ) : (
            <View key="none" style={styles.merchant} testID="price-dash-merchant-none">
              {body}
            </View>
          );
        })}
        <Button
          kind="secondary"
          size="compact"
          label={product.name}
          onPress={() => router.push(productRoute(product.id))}
          testID="price-dash-product"
        />
      </Card>
    </View>
  );
}

/** S26 (EP-062) on the More stack: price trends and the lowest price at each merchant. */
export function PriceOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [filters, setFilters] = useDashboardFilters(CURRENCY_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['dashboard', 'prices', filters.currency],
    queryFn: () => priceDashboard(deps, active, { currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <Screen title={t('screen.S26')} testID="screen-S26">
      <ConflictBanner />
      <Text style={{ color: colors.textMuted }}>{t('priceDash.hint')}</Text>
      {view.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <View testID="price-dash-empty">
          <EmptyState
            icon="basket"
            title={t('priceDash.empty')}
            action={
              <Button
                label={t('priceDash.openProducts')}
                onPress={() => router.push(productsRoute)}
              />
            }
          />
        </View>
      ) : (
        <>
          {data.currencies.length > 1 && (
            <ChoiceList
              label={t('nw.currency')}
              choices={data.currencies.map((c) => ({ value: c, label: c }))}
              value={data.currency}
              onChange={(c) => setFilters({ ...filters, currency: c as CurrencyCode })}
              testID="price-dash-currency"
            />
          )}
          {data.elsewhere > 0 && (
            <Text style={{ color: colors.textMuted }} testID="price-dash-elsewhere">
              {t('priceDash.elsewhere', { count: String(data.elsewhere) })}
            </Text>
          )}
          {data.rows.map((row) => (
            <PriceCard key={`${row.product.id}-${row.group.group}`} row={row} />
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fact: { gap: 2, paddingVertical: SPACE.xs },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  section: { fontSize: TYPE.label.size, fontWeight: '700', marginTop: SPACE.md },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: SPACE.sm,
  },
  title: { flex: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  merchant: { minHeight: 48, justifyContent: 'center', paddingVertical: SPACE.xs },
});
