// EP-060 (S24; Release 2 plan, D5): the Investment dashboard on Android, as on web. Read only.
// Today's totals are S34's own cards; the history shows each month from the trades and prices
// dated up to it. Gains are simple gains over cost, never annualized; nothing here is income or
// expense.
import {
  CURRENCY_DASHBOARD_RULES,
  investmentDashboard,
  type InvestmentDashboard,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { formatBasisPoints } from '@expense-planner/domain';
import { SPACE, TYPE, formatLocalDate, formatMonth } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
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
import {
  FactLine,
  GoldTotalsCard,
  HoldingListRow,
  InvestmentWalletListRow,
  WalletTotalsCard,
} from './InvestmentScreens.tsx';
import { investmentsRoute } from './parts.ts';

function useMonthLabel(today: string) {
  const { language } = useLanguage();
  const dates = useDates();
  return (asOf: string) =>
    asOf === today
      ? formatLocalDate(asOf, language, dates)
      : formatMonth(asOf.slice(0, 7), language);
}

function GoldHistory({ view }: { view: InvestmentDashboard }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const label = useMonthLabel(view.today);
  const money = (amountMinor: number) => ({ currency: view.currency, amountMinor });
  return (
    <Card title={t('invDash.goldHistory')}>
      <View style={styles.stack} testID="inv-dash-gold-history">
        {view.goldHistory.some((p) => p.valued > 0) && (
          <FinancialTrendChart
            title={t('invDash.goldChart')}
            points={view.goldHistory.map((p) => ({
              key: p.asOf,
              label: label(p.asOf),
              money: money(p.valueMinor),
            }))}
          />
        )}
        {view.goldHistory.map((p) => (
          <View key={p.asOf} style={styles.month} testID={`inv-dash-gold-${p.asOf}`}>
            <Text accessibilityRole="header" style={[styles.caption, { color: colors.text }]}>
              {label(p.asOf)}
            </Text>
            <FactLine label={t('inv.remainingCost')}>
              <AmountText money={money(p.remainingCostMinor)} />
            </FactLine>
            <FactLine
              label={`${t('inv.value')} · ${t('inv.valuedCount', {
                valued: String(p.valued),
                count: String(p.count),
              })}`}
            >
              {p.valued > 0 ? <AmountText money={money(p.valueMinor)} /> : t('invDash.notValued')}
            </FactLine>
            {p.valued > 0 && (
              <FactLine label={t('inv.unrealized')}>
                <AmountText money={money(p.unrealizedGainMinor)} />
              </FactLine>
            )}
            <FactLine label={t('inv.realized')}>
              <AmountText money={money(p.realizedGainMinor)} />
            </FactLine>
          </View>
        ))}
      </View>
    </Card>
  );
}

function WalletHistory({ view }: { view: InvestmentDashboard }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const label = useMonthLabel(view.today);
  const money = (amountMinor: number) => ({ currency: view.currency, amountMinor });
  return (
    <Card title={t('invDash.walletHistory')}>
      <View style={styles.stack} testID="inv-dash-wallet-history">
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('invDash.walletHistoryHint')}
        </Text>
        {view.walletHistory.map((p) => (
          <View key={p.asOf} style={styles.month} testID={`inv-dash-wallet-${p.asOf}`}>
            <Text accessibilityRole="header" style={[styles.caption, { color: colors.text }]}>
              {label(p.asOf)}
            </Text>
            <FactLine label={t('inv.cost')}>
              <AmountText money={money(p.costMinor)} />
            </FactLine>
            <FactLine label={t('inv.realized')}>
              <AmountText money={money(p.realizedGainMinor)} />
            </FactLine>
            {p.uncosted > 0 && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('inv.uncostedHint')}
              </Text>
            )}
          </View>
        ))}
      </View>
    </Card>
  );
}

/** S24 (EP-060) on the More stack: gold and investment wallets, today and by month. */
export function InvestmentOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [filters, setFilters] = useDashboardFilters(CURRENCY_DASHBOARD_RULES);
  const view = useQuery({
    queryKey: ['investments', 'dashboard', filters.currency],
    queryFn: () => investmentDashboard(deps, active, { currency: filters.currency }),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  const heading = (text: string) => (
    <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
      {text}
    </Text>
  );
  return (
    <Screen title={t('screen.S24')} testID="screen-S24">
      <ConflictBanner />
      <Text style={{ color: colors.textMuted }}>{t('invDash.hint')}</Text>
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data === null || data === undefined ? (
        <View testID="inv-dash-empty">
          <EmptyState
            icon="chart"
            title={t('invDash.empty')}
            action={
              <Button
                label={t('invDash.openInvestments')}
                onPress={() => router.push(investmentsRoute)}
              />
            }
          />
        </View>
      ) : (
        <>
          {data.currencies.length > 1 && (
            <ChoiceList
              label={t('invDash.currency')}
              choices={data.currencies.map((c) => ({ value: c, label: c }))}
              value={data.currency}
              onChange={(c) => setFilters({ ...filters, currency: c as CurrencyCode })}
              testID="inv-dash-currency"
            />
          )}
          {data.gold && (
            <>
              {heading(t('inv.gold'))}
              <GoldTotalsCard total={data.gold} />
              {data.goldGainBasisPoints !== null && (
                <Text style={{ color: colors.textMuted }} testID="inv-dash-gold-gain">
                  {t('invDash.gain', { percent: formatBasisPoints(data.goldGainBasisPoints) })}
                </Text>
              )}
              {data.holdings.map((row) => (
                <HoldingListRow key={row.holding.id} row={row} />
              ))}
              {data.goldHistory.length > 0 && <GoldHistory view={data} />}
            </>
          )}
          {data.wallets && (
            <>
              {heading(t('inv.wallets'))}
              <WalletTotalsCard total={data.wallets} />
              {data.walletsGainBasisPoints !== null && (
                <Text style={{ color: colors.textMuted }} testID="inv-dash-wallets-gain">
                  {t('invDash.gain', { percent: formatBasisPoints(data.walletsGainBasisPoints) })}
                </Text>
              )}
              {data.walletRows.map((row) => (
                <InvestmentWalletListRow key={row.wallet.id} row={row} />
              ))}
              {data.walletHistory.length > 0 && <WalletHistory view={data} />}
            </>
          )}
          <Button
            kind="secondary"
            label={t('invDash.seeInvestments')}
            onPress={() => router.push(investmentsRoute)}
            testID="inv-dash-see-investments"
          />
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('inv.status.manual')}
          </Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACE.sm },
  month: { gap: SPACE.xs },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  heading: { fontSize: TYPE.label.size, fontWeight: '700', marginTop: SPACE.md },
});
