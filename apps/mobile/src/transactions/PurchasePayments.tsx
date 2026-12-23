// EP-017 (ADR-052, D8) on Android, as on web: S04 "Pay from several wallets". 2 to 10 payments in
// one currency, each with its wallet, amount and an optional card of that wallet. A refused save
// is said next to Save, as on the rest of S04.
import { CurrencyAmountInput } from '../components/premium.tsx';
import {
  parsePositiveAmount,
  type PurchasePaymentForm,
  type TransactionEditor,
} from '@expense-planner/application';
import { MAX_GROUP_PAYMENTS, MIN_GROUP_PAYMENTS } from '@expense-planner/contracts';
import { cardLabel, formatAmount, toIsolatedText } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

const EMPTY: PurchasePaymentForm = { walletId: '', amount: '', cardId: '' };

/** The total of the payments typed so far, or null while one is not a valid amount. */
export function purchaseTotalMinor(
  editor: TransactionEditor,
  payments: readonly PurchasePaymentForm[],
): number | null {
  const currency = editor.wallets.find((w) => w.id === payments[0]?.walletId)?.currency;
  if (!currency) return null;
  let total = 0;
  for (const p of payments) {
    const minor = parsePositiveAmount(p.amount, currency);
    if (minor === null) return null;
    total += minor;
  }
  return total;
}

export function PurchasePayments({
  editor,
  payments,
  onChange,
}: {
  editor: TransactionEditor;
  payments: PurchasePaymentForm[];
  onChange: (payments: PurchasePaymentForm[]) => void;
}) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const currency = editor.wallets.find((w) => w.id === payments[0]?.walletId)?.currency;
  const total = purchaseTotalMinor(editor, payments);
  const update = (i: number, changes: Partial<PurchasePaymentForm>) =>
    onChange(payments.map((p, j) => (j === i ? { ...p, ...changes } : p)));
  // Active wallets only; after the first, only wallets in its currency (one currency, D8).
  const choices = (i: number): WalletChoice[] =>
    editor.wallets
      .filter((w) => w.archivedAt === null)
      .filter((w) => i === 0 || currency === undefined || w.currency === currency)
      .filter((w) => !payments.some((p, j) => j !== i && p.walletId === w.id))
      .map((w) => ({ id: w.id, name: w.name, type: w.type, currency: w.currency }));
  return (
    <View style={styles.block} testID="purchase-payments">
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {t('purchase.legend')}
      </Text>
      {payments.map((p, i) => {
        const n = String(i + 1);
        const cards = (editor.cards ?? []).filter((c) => c.card.walletId === p.walletId);
        return (
          <Card key={i}>
            <View testID={`purchase-line-${i}`} style={styles.line}>
              <Text style={[styles.lineTitle, { color: colors.text }]}>
                {t('purchase.payment', { n })}
              </Text>
              <WalletSelector
                label={t('purchase.wallet', { n })}
                wallets={choices(i)}
                value={p.walletId || null}
                onChange={(walletId) => update(i, { walletId, cardId: '' })}
                testID={`purchase-wallet-${i}`}
              />
              <CurrencyAmountInput
                compact
                currency={currency ?? ''}
                label={t('purchase.amount', { n })}
                value={p.amount}
                onChange={(amount) => update(i, { amount })}
                keyboardType="numbers-and-punctuation"
                testID={`purchase-amount-${i}`}
              />
              {cards.length > 0 && (
                <ChoiceList
                  label={t('purchase.card', { n })}
                  choices={[
                    { value: '', label: t('purchase.noCard') },
                    ...cards.map(({ card }) => ({
                      value: card.id,
                      label: cardLabel(card, language),
                    })),
                  ]}
                  value={p.cardId}
                  onChange={(cardId) => update(i, { cardId })}
                  testID={`purchase-card-${i}`}
                />
              )}
              {payments.length > MIN_GROUP_PAYMENTS && (
                <View style={styles.actions}>
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('purchase.remove', { n })}
                    onPress={() => onChange(payments.filter((_, j) => j !== i))}
                    testID={`purchase-remove-${i}`}
                  />
                </View>
              )}
            </View>
          </Card>
        );
      })}
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: colors.textMuted }}
        testID="purchase-total"
      >
        {total !== null && currency
          ? t('purchase.total', {
              amount: toIsolatedText(formatAmount({ currency, amountMinor: total }, language)),
            })
          : ''}
      </Text>
      {payments.length < MAX_GROUP_PAYMENTS && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            size="compact"
            label={t('purchase.add')}
            onPress={() => onChange([...payments, EMPTY])}
            testID="purchase-add"
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8, marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '600' },
  line: { gap: 8 },
  lineTitle: { fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
