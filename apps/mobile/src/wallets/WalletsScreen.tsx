import {
  moveWallet,
  restoreWallet,
  walletOverview,
  type WalletSummary,
  walletBalanceView,
} from '@expense-planner/application';
import type { CombinedEstimate } from '@expense-planner/domain';
import {
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatLocalDate,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Icon } from '../components/Icon.tsx';
import { BalanceLines, EmptyState, PremiumBalanceCard } from '../components/premium.tsx';
import { WalletCard } from '../components/selectors.tsx';
import { Screen } from '../components/Screen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText, problemOf, useProblemText, type Problem } from './parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';

/**
 * S06 wallet list (EP-009; Batch 1): a summary card per currency (D1), then wallet cards
 * grouped Active and Archived, each with Move up and Move down.
 */
export function WalletsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const problemText = useProblemText();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const overview = useQuery({
    queryKey: ['wallets', 'overview'],
    queryFn: () => walletOverview(active),
  });

  const act = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) => setProblem(problemOf(error)));
  };

  const list = (items: WalletSummary[], archived = false) =>
    items.map(({ wallet, balanceMinor }, index) => (
      <View key={wallet.id} style={styles.row}>
        <View style={styles.cardCell}>
          <WalletCard
            name={wallet.name}
            type={wallet.type}
            currency={wallet.currency}
            view={walletBalanceView(wallet.type, balanceMinor)}
            archived={archived}
            onPress={() => router.push(`/wallets/${wallet.id}`)}
            testID={`wallet-${wallet.name}`}
            labelTestID={`balance-label-${wallet.name}`}
          />
        </View>
        <View style={styles.move}>
          {(['up', 'down'] as const).map((direction) => {
            const disabled = direction === 'up' ? index === 0 : index === items.length - 1;
            return (
              <Pressable
                key={direction}
                accessibilityRole="button"
                accessibilityLabel={t(direction === 'up' ? 'wallets.moveUp' : 'wallets.moveDown', {
                  name: wallet.name,
                })}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => act(() => moveWallet(deps, active, wallet.id, direction))}
                style={styles.moveButton}
              >
                <Icon
                  name={direction === 'up' ? 'chevronUp' : 'chevronDown'}
                  size={20}
                  color={disabled ? colors.disabled : colors.text}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
    ));

  const data = overview.data;
  return (
    <Screen title={t('screen.S06')} testID="screen-S06">
      <View style={styles.actions}>
        <Button label={t('wallets.add')} onPress={() => router.push('/wallets/new')} />
      </View>
      <ErrorText text={problemText(problem)} />
      {overview.isPending && <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>}
      {overview.isError && (
        <ScreenError message={t('error.generic')} onRetry={() => void overview.refetch()} />
      )}
      {data && (
        <>
          {/* D1: one summary card per currency; no currency is combined without a rate. */}
          {data.totals.length > 0 && (
            <Text
              accessibilityRole="header"
              style={[styles.sectionText, styles.heading, { color: colors.text }]}
            >
              {t(
                data.totals.some((x) => x.owedMinor !== null)
                  ? 'wallets.totalsWithOwed'
                  : 'wallets.totals',
              )}
            </Text>
          )}
          {data.totals.map(
            ({ currency, totalMinor, owedMinor, availableCashMinor, investmentMinor }) => (
              <PremiumBalanceCard
                key={currency}
                label={`${t('wallets.total')} · ${currency}`}
                money={{ currency, amountMinor: totalMinor }}
                compact
              >
                <BalanceLines
                  lines={[
                    {
                      label: t('dash.availableCash'),
                      money: { currency, amountMinor: availableCashMinor },
                    },
                    ...(investmentMinor !== null
                      ? [
                          {
                            label: t('dash.investment'),
                            money: { currency, amountMinor: investmentMinor },
                            testID: 'total-investment',
                          },
                        ]
                      : []),
                    ...(owedMinor !== null
                      ? [
                          {
                            label: t('wallet.amountOwed'),
                            money: { currency, amountMinor: owedMinor },
                            testID: 'total-owed',
                          },
                        ]
                      : []),
                  ]}
                />
              </PremiumBalanceCard>
            ),
          )}
          {data.totals.length > 0 && <Estimate estimate={data.estimate} />}
          {data.active.length === 0 && data.archived.length === 0 && (
            // The screen's Add wallet is the one action (EP-093).
            <EmptyState icon="wallets" title={t('wallets.empty')} />
          )}
          {data.active.length > 0 && (
            <Text
              accessibilityRole="header"
              style={[styles.sectionText, styles.heading, { color: colors.text }]}
            >
              {t('wallets.active')} ({data.active.length})
            </Text>
          )}
          {list(data.active)}
          {data.archived.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showArchived }}
              onPress={() => setShowArchived(!showArchived)}
              style={styles.section}
            >
              <Text style={[styles.sectionText, { color: colors.text }]}>
                {t('wallets.archived')} ({data.archived.length})
              </Text>
            </Pressable>
          )}
          {showArchived && list(data.archived, true)}
          {data.deleted.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showDeleted }}
              onPress={() => setShowDeleted(!showDeleted)}
              style={styles.section}
            >
              <Text style={[styles.sectionText, { color: colors.text }]}>
                {t('wallets.deleted')} ({data.deleted.length})
              </Text>
            </Pressable>
          )}
          {showDeleted &&
            data.deleted.map((wallet) => (
              <View key={wallet.id} style={styles.row}>
                <Text style={[styles.name, styles.cardText, { color: colors.text }]}>
                  {wallet.name}
                </Text>
                <Button
                  kind="secondary"
                  label={t('wallets.restore', { name: wallet.name })}
                  onPress={() => act(() => restoreWallet(deps, active, wallet))}
                />
              </View>
            ))}
        </>
      )}
    </Screen>
  );
}

/** EP-030: the totals combined at the user's rates, always labelled as an estimate (ADR-001). */
export function Estimate({ estimate }: { estimate: CombinedEstimate }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  if (estimate.status === 'notNeeded') return null;
  if (estimate.status === 'missingRates') {
    return (
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push('/more/rates')}
        style={styles.estimate}
        testID="estimate-missing"
      >
        <Text style={[styles.meta, { color: colors.textMuted }]}>
          {t('wallets.estimate.missing', { currencies: estimate.missing.join(', ') })}
        </Text>
        <Text style={[styles.meta, { color: colors.link }]}>{t('settings.rates')}</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.estimate} testID="estimate">
      <Text style={[styles.meta, { color: colors.text }]}>
        {t('wallets.estimate', {
          amount: toIsolatedText(formatAmount(estimate.total, language)),
        })}
      </Text>
      {estimate.rates.map((line) => (
        <Text key={line.currency} style={[styles.meta, { color: colors.textMuted }]}>
          {t('wallets.estimate.line', {
            currency: line.currency,
            rate: line.rate,
            date: formatLocalDate(line.setOn, language, dates),
          })}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  estimate: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', marginTop: SPACE.sm },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, marginTop: SPACE.sm },
  cardCell: { flex: 1, minWidth: 0 },
  heading: { marginTop: SPACE.lg },
  // A long amount moves to its own line rather than squeezing the wallet name (EP-069).
  card: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
  },
  cardText: { flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 96, gap: 2 },
  name: { fontSize: TYPE.body.size, fontWeight: '600' },
  meta: { fontSize: TYPE.caption.size },
  warning: { fontSize: TYPE.caption.size, fontWeight: '600' },
  move: { gap: 2 },
  moveButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { fontSize: TYPE.body.size, marginTop: SPACE.lg },
  section: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', marginTop: SPACE.lg },
  sectionText: { fontSize: TYPE.label.size, fontWeight: '600' },
});
