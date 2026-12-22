// EP-043 PR D (ADR-031; owner, 2026-12-22): S07's Investment section on Android. A bank or other
// wallet in another currency than the base currency can be tracked: it leaves Available cash and
// shows on the Investment line. Starting, ending and the opening cost post nothing and change no
// balance. Buy and Sell are transfers (ADR-031), opened in S04.
import {
  canTrackInvestment,
  endInvestmentTracking,
  holdingIssueOf,
  investmentWalletDetail,
  openingCostText,
  parseOpeningCost,
  setInvestmentOpeningCost,
  startInvestmentTracking,
  type HoldingIssue,
} from '@expense-planner/application';
import type { Wallet } from '@expense-planner/contracts';
import { localDateOf } from '@expense-planner/domain';
import { SPACE, TYPE, formatLocalDate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Field } from '../components/Field.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { StatusLine } from './InvestmentScreens.tsx';
import { RATES_ROUTE, holdingMessageOf, investmentsRoute } from './parts.ts';

function FactLine({
  label,
  children,
  testID,
}: {
  label: string;
  children: ReactNode;
  testID: string;
}) {
  const colors = useTheme();
  return (
    <View style={styles.inline} testID={testID}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      {typeof children === 'string' ? (
        <Text style={{ color: colors.text }}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

export function InvestmentWalletSection({ wallet }: { wallet: Wallet }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const toast = useToast();
  const router = useRouter();
  const base = active.profile.baseCurrency;
  const detail = useQuery({
    queryKey: ['investments', 'wallet', wallet.id],
    queryFn: () => investmentWalletDetail(deps, active, wallet.id),
  });
  const [panel, setPanel] = useState<'start' | 'opening' | null>(null);
  const [periodId, setPeriodId] = useState('');
  const [cost, setCost] = useState('');
  const [problem, setProblem] = useState<HoldingIssue | 'openingCost' | null>(null);
  const [busy, setBusy] = useState(false);
  if (detail.isPending) return null;
  const row = detail.data ?? null;
  const tracking = row?.tracking === true;
  const period = row?.period ?? null;
  const costCurrency = period?.costCurrency ?? base;
  const allowed = canTrackInvestment(wallet, base);
  if (!tracking && !allowed && (row === null || row.periods.length === 0)) {
    // Only bank and other wallets in another currency (Q5); cash and credit never show it.
    return wallet.type === 'bank' || wallet.type === 'other' ? (
      <Card title={t('inv.track.title')}>
        <Text style={[styles.caption, { color: colors.textMuted }]} testID="investment-section">
          {t('inv.track.notAllowed', { currency: base })}
        </Text>
      </Card>
    ) : null;
  }
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    setBusy(true);
    work()
      .then(() => {
        toast.saved();
        setPanel(null);
      })
      .catch((e: unknown) => setProblem(holdingIssueOf(e)))
      .finally(() => setBusy(false));
  };
  const open = (next: 'start' | 'opening') => {
    setPanel(next);
    setProblem(null);
    if (next === 'start') {
      setPeriodId(deps.ids.newId());
      setCost('');
    } else {
      setCost(openingCostText(period?.openingCostMinor ?? null, costCurrency));
    }
  };
  const date = (instant: string) =>
    formatLocalDate(localDateOf(instant, active.profile.timeZone), language, dates);
  const walletMoney = (amountMinor: number) => ({ currency: wallet.currency, amountMinor });
  const costMoney = (amountMinor: number) => ({ currency: costCurrency, amountMinor });
  const ended = (row?.periods ?? []).filter((p) => p.endedAt !== null);
  return (
    <Card title={t('inv.track.title')}>
      <View style={styles.stack} testID="investment-section">
        {tracking && period ? (
          <>
            <Text style={[styles.caption, { color: colors.textMuted }]} testID="investment-since">
              {t('inv.track.since', { date: date(period.startedAt) })}
            </Text>
            <FactLine label={t('inv.quantity')} testID="investment-quantity">
              <AmountText money={walletMoney(period.costedMinor + period.uncostedMinor)} />
            </FactLine>
            <FactLine label={t('inv.costed')} testID="investment-costed">
              <AmountText money={walletMoney(period.costedMinor)} />
            </FactLine>
            {period.uncostedMinor > 0 && (
              <FactLine label={t('inv.uncosted')} testID="investment-uncosted">
                <AmountText money={walletMoney(period.uncostedMinor)} />
              </FactLine>
            )}
            <FactLine label={t('inv.cost')} testID="investment-cost">
              <AmountText money={costMoney(period.costMinor)} />
            </FactLine>
            {row.averageRate !== null && (
              <FactLine label={t('inv.avgRate')} testID="investment-average-rate">
                {t('inv.avgRateValue', {
                  rate: row.averageRate,
                  cost: costCurrency,
                  currency: wallet.currency,
                })}
              </FactLine>
            )}
            {row.rate !== null && (
              <FactLine label={t('inv.currentRate')} testID="investment-rate">
                {t('inv.avgRateValue', {
                  rate: row.rate.rate,
                  cost: costCurrency,
                  currency: wallet.currency,
                })}
              </FactLine>
            )}
            {row.costedValueMinor !== null && (
              <FactLine label={t('inv.valueKnownPart')} testID="investment-value">
                <AmountText money={costMoney(row.costedValueMinor)} />
              </FactLine>
            )}
            {row.unrealizedGainMinor !== null && (
              <FactLine label={t('inv.unrealized')} testID="investment-unrealized">
                <AmountText money={costMoney(row.unrealizedGainMinor)} />
              </FactLine>
            )}
            <FactLine label={t('inv.realized')} testID="investment-realized">
              <AmountText money={costMoney(period.realizedGainMinor)} />
            </FactLine>
            <FactLine label={t('inv.track.setOpeningCost')} testID="investment-opening-cost">
              {period.openingCostMinor === null ? (
                t('inv.openingUnknown')
              ) : (
                <AmountText money={costMoney(period.openingCostMinor)} />
              )}
            </FactLine>
            <StatusLine
              status={row.status}
              testID="investment-status"
              add={{ label: t('inv.addRate'), onPress: () => router.push(RATES_ROUTE) }}
            />
            {period.uncostedMinor > 0 && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('inv.uncostedHint')}
              </Text>
            )}
            {period.incompleteGains && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('inv.incompleteGains')}
              </Text>
            )}
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('inv.performanceHint')}
            </Text>
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('inv.buyHint', { currency: costCurrency })}
            </Text>
            <View style={styles.actions}>
              <Button
                kind="secondary"
                size="compact"
                label={t('inv.buy')}
                testID="investment-buy"
                onPress={() =>
                  router.push({ pathname: '/add', params: { type: 'transfer', to: wallet.id } })
                }
              />
              <Button
                kind="secondary"
                size="compact"
                label={t('inv.sell')}
                testID="investment-sell"
                onPress={() =>
                  router.push({ pathname: '/add', params: { type: 'transfer', wallet: wallet.id } })
                }
              />
              <Button
                kind="secondary"
                size="compact"
                label={t('inv.track.setOpeningCost')}
                expanded={panel === 'opening'}
                testID="investment-opening"
                onPress={() => (panel === 'opening' ? setPanel(null) : open('opening'))}
              />
              <Button
                kind="secondary"
                size="compact"
                label={t('inv.track.stop')}
                testID="investment-stop"
                onPress={() =>
                  Alert.alert(t('inv.track.stopConfirm'), undefined, [
                    { text: t('common.cancel'), style: 'cancel' },
                    {
                      text: t('inv.track.stop'),
                      style: 'destructive',
                      onPress: () => run(() => endInvestmentTracking(deps, active, wallet)),
                    },
                  ])
                }
              />
              <Button
                kind="secondary"
                size="compact"
                label={t('screen.S34')}
                onPress={() => router.push(investmentsRoute)}
              />
            </View>
          </>
        ) : (
          <>
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('inv.track.offHint', { currency: base })}
            </Text>
            {allowed && panel !== 'start' && (
              <Button
                kind="secondary"
                label={t('inv.track.start')}
                testID="investment-start"
                onPress={() => open('start')}
              />
            )}
          </>
        )}
        {panel !== null && (
          <View style={styles.stack} testID="investment-form">
            {panel === 'start' && (
              <AlertText style={{ color: colors.warning }} testID="investment-warning">
                {t('inv.track.warning')}
              </AlertText>
            )}
            <Field
              label={t('inv.track.openingCost', { currency: costCurrency })}
              hint={t('inv.track.openingCostHint')}
              value={cost}
              onChangeText={setCost}
              keyboardType="decimal-pad"
              ltr
              error={problem === 'openingCost' ? t('inv.error.openingCost') : null}
              testID="investment-opening-input"
            />
            <View style={styles.actions}>
              <Button kind="secondary" label={t('common.cancel')} onPress={() => setPanel(null)} />
              <Button
                label={t(panel === 'start' ? 'inv.track.confirm' : 'inv.track.saveOpeningCost')}
                disabled={busy}
                testID="investment-confirm"
                onPress={() => {
                  const parsed = parseOpeningCost(cost, costCurrency);
                  if (parsed === 'invalid') {
                    setProblem('openingCost');
                    return;
                  }
                  run(() =>
                    panel === 'start'
                      ? startInvestmentTracking(deps, active, wallet, {
                          periodId,
                          openingCostMinor: parsed,
                        })
                      : setInvestmentOpeningCost(deps, active, wallet, parsed),
                  );
                }}
              />
            </View>
          </View>
        )}
        {problem && problem !== 'openingCost' && (
          <AlertText style={{ color: colors.expense }}>{t(holdingMessageOf(problem))}</AlertText>
        )}
        {ended.length > 0 && (
          <View style={styles.stack} testID="investment-past">
            <Text style={[styles.bold, { color: colors.text }]}>{t('inv.track.past')}</Text>
            {ended.map((p) => (
              <View key={p.periodId} style={styles.inline}>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {t('inv.track.period', { from: date(p.startedAt), to: date(p.endedAt!) })}
                </Text>
                <AmountText
                  money={{ currency: p.costCurrency, amountMinor: p.realizedGainMinor }}
                />
              </View>
            ))}
          </View>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  bold: { fontWeight: '700' },
  stack: { gap: SPACE.sm },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
