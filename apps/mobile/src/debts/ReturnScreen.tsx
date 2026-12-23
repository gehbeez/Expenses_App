// ADR-048 (Batch 10 PR B, EP-104) on Android, as on web: Return of an installment purchase. One
// refund total split between cash back to a wallet and an amount off what is owed, reviewed and
// then confirmed as one command (D2). The rules and figures live in `@expense-planner/application`.
import { CurrencyAmountInput } from '../components/premium.tsx';
import {
  returnEditor,
  returnIssueOf,
  returnPreview,
  saveReturn,
  type DebtIssue,
  type ReturnEditor,
  type ReturnForm,
  type ReturnIssue,
  type ReturnPreview,
} from '@expense-planner/application';
import { SPACE, TYPE, formatAmount, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { usePinned } from '../app-state/usePinned.ts';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { debtMessageOf } from './parts.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

/** Issues the refund form already words; the rest are a debt's or the Return's own. */
const REFUND_ISSUES: ReadonlySet<string> = new Set([
  'overCap',
  'beforeOriginal',
  'appliedAmount',
  'rate',
  'amountOrRateNeeded',
  'appliedMismatch',
  'wallet',
  'amount',
  'date',
  'note',
  'conflict',
]);

const returnMessageOf = (issue: ReturnIssue): MessageKey =>
  issue === 'nothingToReturn' || issue === 'overOwed' || issue === 'notFound'
    ? (`return.error.${issue}` as MessageKey)
    : REFUND_ISSUES.has(issue)
      ? (`refund.error.${issue}` as MessageKey)
      : debtMessageOf(issue as DebtIssue);

export function ReturnScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'return', id, instance],
    queryFn: async () => {
      const found = await returnEditor(deps, active, id);
      if (!found) throw new Error(`purchase ${id} cannot be returned`);
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('return.title')} testID="screen-S04-return">
        <ScreenError message={t('return.error.notFound')} onRetry={() => void editor.refetch()} />
      </Screen>
    );
  }
  return <ReturnFormView editor={editor.data} />;
}

function ReturnFormView({ editor: loaded }: { editor: ReturnEditor }) {
  // EP-109: the ids the form opened with stay with what was typed.
  const editor = usePinned(loaded, ['returnId', 'walletRefundId', 'debtRefundId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<ReturnForm>(editor.initial);
  const [review, setReview] = useState<ReturnPreview | null>(null);
  const [problem, setProblem] = useState<ReturnIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<ReturnForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setReview(null);
  };
  const currency = editor.purchase.currency;
  const text = (amountMinor: number, c = currency) =>
    formatAmount({ currency: c, amountMinor }, language).text;
  const wallet = editor.wallets.find((w) => w.id === form.walletId) ?? null;
  const cross = wallet !== null && wallet.currency !== currency;
  const limitMinor = ((): number | null => {
    try {
      return returnPreview(
        editor,
        { ...form, walletAmount: '', debtAmount: '' },
        new Date().toISOString(),
      ).debtLimitMinor;
    } catch {
      return null;
    }
  })();
  const errorFor = (...issues: ReturnIssue[]) =>
    problem !== null && issues.includes(problem) ? t(returnMessageOf(problem)) : null;
  const FIELD: readonly ReturnIssue[] = [
    'wallet',
    'amount',
    'appliedAmount',
    'rate',
    'amountOrRateNeeded',
    'overOwed',
    'note',
  ];
  const muted = [styles.caption, { color: colors.textMuted }];

  const startReview = () => {
    setProblem(null);
    try {
      const preview = returnPreview(editor, form, new Date().toISOString());
      if (preview.totalMinor === 0) setProblem('nothingToReturn');
      else if (preview.overCap) setProblem('overCap');
      else if (preview.debtMinor > 0 && editor.debtPartBlocked !== null) {
        setProblem(editor.debtPartBlocked);
      } else if (preview.overOwed) setProblem('overOwed');
      else setReview(preview);
    } catch (error) {
      setProblem(returnIssueOf(error));
    }
  };

  return (
    <Screen title={t('return.title')} testID="screen-S04-return" avoidKeyboard>
      <Text style={muted}>{t('return.intro')}</Text>
      <Card>
        <Text style={{ color: colors.text }}>
          {editor.purchase.note ?? t('inst.purchase')} · {text(editor.purchase.amountMinor)}
        </Text>
        <Text style={muted} testID="return-refundable">
          {t('return.refundable', { amount: text(editor.refundableMinor) })}
        </Text>
        <Text style={muted} testID="return-owed">
          {t('return.owed', { amount: text(editor.owedMinor) })}
        </Text>
      </Card>
      <View pointerEvents={review === null ? 'auto' : 'none'} style={styles.group}>
        <ChoiceList
          label={t('return.wallet')}
          choices={[
            { value: '', label: t('return.noWallet') },
            ...editor.wallets.map((w) => ({ value: w.id, label: `${w.name} ${w.currency}` })),
          ]}
          value={form.walletId}
          onChange={(walletId) => set({ walletId })}
          testID="return-wallet"
        />
        {form.walletId !== '' && (
          <CurrencyAmountInput
            compact
            currency={wallet?.currency ?? ''}
            label={`${t('return.walletAmount')}${wallet ? ` (${wallet.currency})` : ''}`}
            value={form.walletAmount}
            onChange={(walletAmount) => set({ walletAmount })}
            keyboardType="decimal-pad"
            error={errorFor('amount', 'wallet')}
            testID="return-wallet-amount"
          />
        )}
        {cross && wallet && (
          <>
            <CurrencyAmountInput
              compact
              currency={currency}
              label={t('refund.applied', { currency })}
              hint={t('refund.applied.hint')}
              value={form.appliedAmount}
              onChange={(appliedAmount) => set({ appliedAmount })}
              keyboardType="decimal-pad"
              error={errorFor('appliedAmount', 'amountOrRateNeeded')}
              testID="return-applied"
            />
            <Field
              label={t('refund.rate', { to: currency, from: wallet.currency })}
              value={form.rate}
              onChangeText={(rate) => set({ rate })}
              keyboardType="decimal-pad"
              ltr
              error={errorFor('rate')}
              testID="return-rate"
            />
          </>
        )}
        {editor.debtPartBlocked === null ? (
          <CurrencyAmountInput
            compact
            currency={editor.debt.currency}
            label={`${t('return.debtAmount')} (${editor.debt.currency})`}
            {...(limitMinor !== null
              ? { hint: t('return.debtLimit', { amount: text(limitMinor) }) }
              : {})}
            value={form.debtAmount}
            onChange={(debtAmount) => set({ debtAmount })}
            keyboardType="decimal-pad"
            error={errorFor('overOwed')}
            testID="return-debt-amount"
          />
        ) : (
          <Text style={muted} testID="return-debt-blocked">
            {t(`return.debtBlocked.${editor.debtPartBlocked}`)}
          </Text>
        )}
        <DateTimeField
          hijri
          label={t('return.date')}
          value={form.localDateTime}
          onChange={(localDateTime) => set({ localDateTime })}
          display={form.localDateTime.replace('T', ' ')}
          error={errorFor('date')}
        />
        <Field
          label={t('return.note')}
          value={form.note}
          onChangeText={(note) => set({ note })}
          multiline
          error={errorFor('note')}
          testID="return-note"
        />
      </View>

      {review !== null && (
        <Card>
          <View accessibilityLiveRegion="polite" testID="return-review">
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {t('return.reviewTitle')}
            </Text>
            {review.walletMinor > 0 && wallet && (
              <Text style={{ color: colors.text }}>
                {t('return.reviewWallet', {
                  amount: text(review.walletMinor, wallet.currency),
                  wallet: review.walletName,
                })}
              </Text>
            )}
            {review.debtMinor > 0 && (
              <Text style={{ color: colors.text }}>
                {t('return.reviewDebt', {
                  amount: text(review.debtMinor),
                  owed: text(review.owedAfterMinor),
                })}
              </Text>
            )}
            <Text style={{ color: colors.text }}>
              {t('return.reviewExpense', { amount: text(review.totalMinor) })}
            </Text>
            <Text style={muted}>
              {t('return.reviewLeft', { amount: text(review.refundableAfterMinor) })}
            </Text>
          </View>
        </Card>
      )}

      {problem !== null && !FIELD.includes(problem) && problem !== 'date' && (
        <AlertText style={{ color: colors.expense }}>{t(returnMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        {review === null ? (
          <Button label={t('return.review')} testID="return-review-button" onPress={startReview} />
        ) : (
          <>
            <Button
              label={t('return.confirm')}
              disabled={busy}
              testID="return-confirm"
              onPress={() => {
                setBusy(true);
                setProblem(null);
                saveReturn(deps, active, editor, form, key)
                  .then(() => {
                    toast.saved();
                    router.back();
                  })
                  .catch((e: unknown) => {
                    setReview(null);
                    setProblem(returnIssueOf(e));
                  })
                  .finally(() => setBusy(false));
              }}
            />
            <Button
              kind="secondary"
              label={t('return.change')}
              testID="return-change"
              onPress={() => setReview(null)}
            />
          </>
        )}
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  title: { fontSize: TYPE.label.size, fontWeight: '600' },
  group: { gap: SPACE.sm },
  actions: { marginTop: SPACE.lg, gap: SPACE.sm },
});
