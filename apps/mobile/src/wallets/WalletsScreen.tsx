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
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Screen } from '../components/Screen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText, problemOf, useProblemText, type Problem } from './parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';

/** S06 wallet list (EP-009): balances from the ledger, totals per currency. */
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

  const list = (items: WalletSummary[]) =>
    items.map(({ wallet, balanceMinor }, index) => {
      const view = walletBalanceView(wallet.type, balanceMinor);
      return (
        <View key={wallet.id} style={styles.row}>
          <Pressable
            accessibilityRole="link"
            testID={`wallet-${wallet.name}`}
            onPress={() => router.push(`/wallets/${wallet.id}`)}
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <View style={styles.cardText}>
              <Text style={[styles.name, { color: colors.text }]}>{wallet.name}</Text>
              <Text style={[styles.meta, { color: colors.textMuted }]}>
                {t(`walletType.${wallet.type}`)} · {wallet.currency}
              </Text>
              {view.label !== 'balance' && (
                <Text
                  style={[styles.meta, { color: colors.textMuted }]}
                  testID={`balance-label-${wallet.name}`}
                >
                  {t(view.label === 'amountOwed' ? 'wallet.amountOwed' : 'wallet.creditBalance')}
                </Text>
              )}
              {view.warnNegative && (
                <Text style={[styles.warning, { color: colors.warning }]}>
                  {t('wallets.negative')}
                </Text>
              )}
            </View>
            <AmountText money={{ currency: wallet.currency, amountMinor: view.amountMinor }} />
          </Pressable>
          <View style={styles.move}>
            {(['up', 'down'] as const).map((direction) => {
              const disabled = direction === 'up' ? index === 0 : index === items.length - 1;
              return (
                <Pressable
                  key={direction}
                  accessibilityRole="button"
                  accessibilityLabel={t(
                    direction === 'up' ? 'wallets.moveUp' : 'wallets.moveDown',
                    {
                      name: wallet.name,
                    },
                  )}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => act(() => moveWallet(deps, active, wallet.id, direction))}
                  style={[
                    styles.moveButton,
                    { borderColor: colors.border, opacity: disabled ? 0.4 : 1 },
                  ]}
                >
                  <Text style={{ color: colors.text }}>{direction === 'up' ? '↑' : '↓'}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      );
    });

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
          {data.totals.length > 0 && (
            <Card
              title={t(
                data.totals.some((x) => x.owedMinor !== null)
                  ? 'wallets.totalsWithOwed'
                  : 'wallets.totals',
              )}
            >
              {data.totals.map(({ currency, totalMinor, owedMinor }) => (
                <View key={currency}>
                  <AmountText money={{ currency, amountMinor: totalMinor }} />
                  {owedMinor !== null && (
                    <View testID="total-owed">
                      <Text style={[styles.meta, { color: colors.textMuted }]}>
                        {t('wallet.amountOwed')}
                      </Text>
                      <AmountText money={{ currency, amountMinor: owedMinor }} />
                    </View>
                  )}
                </View>
              ))}
              <Estimate estimate={data.estimate} />
            </Card>
          )}
          {data.active.length === 0 && data.archived.length === 0 && (
            <Text style={[styles.empty, { color: colors.textMuted }]}>{t('wallets.empty')}</Text>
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
          {showArchived && list(data.archived)}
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
function Estimate({ estimate }: { estimate: CombinedEstimate }) {
  const { t, language } = useLanguage();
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
            date: formatLocalDate(line.setOn, language),
          })}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  estimate: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', marginTop: SPACE.sm },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginTop: SPACE.sm },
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
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { fontSize: TYPE.body.size, marginTop: SPACE.lg },
  section: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', marginTop: SPACE.lg },
  sectionText: { fontSize: TYPE.label.size, fontWeight: '600' },
});
