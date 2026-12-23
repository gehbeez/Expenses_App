// EP-044 (S27; Release 2 plan, D3): net worth on Android, as on web. Read only. Per currency and
// never converted; the combined estimate is today's only, at the user's rates (ADR-038), labelled
// as on S06. Each wallet, asset, holding and debt counts once; gold without a price is listed,
// never counted as zero.
import {
  CURRENCY_DASHBOARD_RULES,
  netWorthView,
  type NetWorthView,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { SPACE, TYPE, formatLocalDate, formatMonth } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { EmptyState, FinancialTrendChart, PremiumBalanceCard } from '../components/premium.tsx';
import { FactLine, StatusLine } from '../investments/InvestmentScreens.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Estimate } from '../wallets/WalletsScreen.tsx';

const OWN = [
  ['walletsMinor', 'nw.wallets', 'nw-wallets'],
  ['investmentWalletsMinor', 'nw.investmentWallets', 'nw-investment-wallets'],
  ['creditInCreditMinor', 'nw.creditInCredit', 'nw-credit-in-credit'],
  ['assetsMinor', 'nw.assetsShare', 'nw-assets'],
  ['goldMinor', 'nw.gold', 'nw-gold'],
  ['receivablesMinor', 'nw.receivables', 'nw-receivables'],
] as const;
const OWE = [
  ['creditOwedMinor', 'nw.creditOwed', 'nw-credit-owed'],
  ['payablesMinor', 'nw.payables', 'nw-payables'],
] as const;

function Position({ view }: { view: NetWorthView }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const p = view.position;
  const money = (amountMinor: number) => ({ currency: p.currency, amountMinor });
  const noPrice = p.missing.filter((m) => m.reason === 'noPrice').length;
  const review = p.missing.length - noPrice;
  return (
    <View style={styles.stack} testID="nw-position">
      <PremiumBalanceCard
        label={t('nw.netWorth')}
        money={money(p.netWorthMinor)}
        period={t('nw.asOf', { date: formatLocalDate(view.today, language, dates) })}
        icon="wallets"
        amountTestID="nw-net-worth"
      />
      {noPrice > 0 && (
        <AlertText style={{ color: colors.warning }} testID="nw-missing">
          {t('nw.missing', { count: String(noPrice) })}
        </AlertText>
      )}
      {review > 0 && (
        <AlertText style={{ color: colors.warning }} testID="nw-review">
          {t('nw.review', { count: String(review) })}
        </AlertText>
      )}
      <Card title={t('nw.own')}>
        <View style={styles.stack}>
          {OWN.filter(([field]) => p[field] !== 0).map(([field, label, testID]) => (
            <FactLine key={field} label={t(label)} testID={testID}>
              <AmountText money={money(p[field])} />
            </FactLine>
          ))}
          <FactLine label={t('nw.totalOwn')} testID="nw-total-own">
            <AmountText money={money(p.totalAssetsMinor)} />
          </FactLine>
        </View>
      </Card>
      <Card title={t('nw.owe')}>
        <View style={styles.stack}>
          {OWE.filter(([field]) => p[field] !== 0).map(([field, label, testID]) => (
            <FactLine key={field} label={t(label)} testID={testID}>
              <AmountText money={money(p[field])} />
            </FactLine>
          ))}
          <FactLine label={t('nw.totalOwe')} testID="nw-total-owe">
            <AmountText money={money(p.totalLiabilitiesMinor)} />
          </FactLine>
        </View>
      </Card>
      {(view.assetsValuation || view.goldValuation) && (
        <Card>
          <View style={styles.stack}>
            {view.assetsValuation && (
              <>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {t('nw.assetValues')}
                </Text>
                <StatusLine status={view.assetsValuation} testID="nw-assets-status" />
              </>
            )}
            {view.goldValuation && (
              <>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {t('nw.goldPrices')}
                </Text>
                <StatusLine status={view.goldValuation} testID="nw-gold-status" />
              </>
            )}
          </View>
        </Card>
      )}
    </View>
  );
}

function Trend({ view }: { view: NetWorthView }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const label = (asOf: string, i: number) =>
    i === view.trend.length - 1
      ? formatLocalDate(asOf, language, dates)
      : formatMonth(asOf.slice(0, 7), language);
  return (
    <Card>
      <View style={styles.stack} testID="nw-trend">
        <FinancialTrendChart
          title={t('nw.trend')}
          points={view.trend.map((p, i) => ({
            key: p.asOf,
            label: label(p.asOf, i),
            money: { currency: view.currency, amountMinor: p.netWorthMinor },
          }))}
        />
        {view.trend.map((p, i) => (
          <FactLine
            key={p.asOf}
            label={label(p.asOf, i) + (p.missing > 0 ? ` · ${t('nw.trendIncomplete')}` : '')}
            testID={`nw-trend-${p.asOf}`}
          >
            <AmountText money={{ currency: view.currency, amountMinor: p.netWorthMinor }} />
          </FactLine>
        ))}
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('nw.trendHint')}</Text>
      </View>
    </Card>
  );
}

/** S27 (EP-044) on the More stack: net worth today, per currency, with a 12-month trend. */
export function NetWorthScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [filters, setFilters] = useDashboardFilters(CURRENCY_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['dashboard', 'netWorth', filters.currency],
    queryFn: () => netWorthView(deps, active, { currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <Screen title={t('screen.S27')} testID="screen-S27">
      <ConflictBanner />
      <Text style={{ color: colors.textMuted }}>{t('nw.hint')}</Text>
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <View testID="nw-empty">
          <EmptyState
            icon="wallets"
            title={t('nw.empty')}
            action={<Button label={t('nw.openWallets')} onPress={() => router.push('/wallets')} />}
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
              testID="nw-currency"
            />
          )}
          <Position view={data} />
          {data.currencies.length > 1 && (
            <Card>
              <View style={styles.stack} testID="nw-estimate">
                <Estimate estimate={data.estimate} />
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {t('nw.estimateHint')}
                </Text>
              </View>
            </Card>
          )}
          <Trend view={data} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACE.sm },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
