// ADR-050 (EP-116) on Android, as on web: give back part or all of an income. One return, from
// any active wallet, reviewed and then confirmed as one command. A split income takes each
// category's part, typed or spread in proportion. The rules live in `@expense-planner/application`.
import { CurrencyAmountInput } from '../components/premium.tsx';
import {
  incomeReturnEditor,
  incomeReturnIssueOf,
  incomeReturnPreview,
  saveIncomeReturn,
  type IncomeReturnEditor,
  type IncomeReturnForm,
  type IncomeReturnIssue,
  type IncomeReturnPreview,
} from '@expense-planner/application';
import { currencyInfo } from '@expense-planner/contracts';
import { SPACE, TYPE, formatAmount, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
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

const messageOf = (issue: IncomeReturnIssue): MessageKey =>
  `incomeReturn.error.${issue}` as MessageKey;

const FIELD: readonly IncomeReturnIssue[] = [
  'wallet',
  'amount',
  'appliedAmount',
  'rate',
  'lines',
  'date',
  'note',
];

export function IncomeReturnScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['transactions', 'incomeReturn', id, instance],
    queryFn: async () => {
      const found = await incomeReturnEditor(deps, active, id);
      if (!found) throw new Error('nothing to return');
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('incomeReturn.title')} testID="screen-S05-income-return-form">
        <ScreenError
          message={t('incomeReturn.error.notFound')}
          onRetry={() => void editor.refetch()}
        />
      </Screen>
    );
  }
  return <IncomeReturnFormView editor={editor.data} />;
}

function IncomeReturnFormView({ editor: loaded }: { editor: IncomeReturnEditor }) {
  // EP-109: the id the form opened with stays with what was typed.
  const editor = usePinned(loaded, ['refundId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<IncomeReturnForm>(editor.initial);
  const [review, setReview] = useState<IncomeReturnPreview | null>(null);
  const [problem, setProblem] = useState<IncomeReturnIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<IncomeReturnForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setReview(null);
  };
  const currency = editor.income.currency;
  const wallet = editor.wallets.find((w) => w.id === form.walletId) ?? null;
  const cross = wallet !== null && wallet.currency !== currency;
  const digits = String(currencyInfo(wallet?.currency ?? currency).exponent);
  const money = (amountMinor: number, of = currency) =>
    formatAmount({ currency: of, amountMinor }, language).text;
  const nameOf = (categoryId: string) =>
    editor.lines.find((l) => l.categoryId === categoryId)?.categoryName ?? '—';
  const typedLines = Object.values(form.lines).some((v) => v.trim() !== '');
  const leftMinor = ((): number | null => {
    if (!editor.split || !typedLines) return null;
    try {
      const p = incomeReturnPreview(editor, form);
      return p.appliedMinor - p.linesMinor;
    } catch {
      return null;
    }
  })();
  const errorFor = (...issues: IncomeReturnIssue[]) =>
    problem !== null && issues.includes(problem) ? t(messageOf(problem), { digits }) : null;
  const muted = [styles.caption, { color: colors.textMuted }];

  const startReview = () => {
    setProblem(null);
    try {
      const preview = incomeReturnPreview(editor, form);
      if (preview.overCap) setProblem('overCap');
      else if (preview.linesTyped && preview.linesMinor !== preview.appliedMinor)
        setProblem('lines');
      else setReview(preview);
    } catch (error) {
      setProblem(incomeReturnIssueOf(error));
    }
  };

  return (
    <Screen title={t('incomeReturn.title')} testID="screen-S05-income-return-form" avoidKeyboard>
      <Text style={muted}>{t('incomeReturn.intro')}</Text>
      <Card>
        <Text style={{ color: colors.text }}>
          {t('incomeReturn.received')}: {money(editor.receivedMinor)}
        </Text>
        {editor.returnedMinor > 0 && (
          <Text style={muted}>
            {t('incomeReturn.returned')}: {money(editor.returnedMinor)}
          </Text>
        )}
        <Text style={muted} testID="income-returnable">
          {t('incomeReturn.returnable')}: {money(editor.returnableMinor)}
        </Text>
      </Card>
      <View pointerEvents={review === null ? 'auto' : 'none'} style={styles.group}>
        <CurrencyAmountInput
          compact
          currency={wallet?.currency ?? currency}
          label={`${t('incomeReturn.amount')} (${wallet?.currency ?? currency})`}
          value={form.amount}
          onChange={(amount) => set({ amount })}
          keyboardType="decimal-pad"
          error={errorFor('amount')}
          testID="income-return-amount"
        />
        <ChoiceList
          label={t('incomeReturn.wallet')}
          choices={editor.wallets.map((w) => ({ value: w.id, label: `${w.name} ${w.currency}` }))}
          value={form.walletId}
          onChange={(walletId) => set({ walletId, appliedAmount: '', rate: '' })}
          testID="income-return-wallet"
        />
        {errorFor('wallet') !== null && (
          <AlertText style={{ color: colors.expense }}>{errorFor('wallet')}</AlertText>
        )}
        {cross && wallet && (
          <View style={styles.group} testID="income-return-cross">
            <CurrencyAmountInput
              compact
              currency={currency}
              label={t('incomeReturn.applied', { currency })}
              hint={t('incomeReturn.applied.hint')}
              value={form.appliedAmount}
              onChange={(appliedAmount) => set({ appliedAmount })}
              keyboardType="decimal-pad"
              error={errorFor('appliedAmount', 'amountOrRateNeeded')}
              testID="income-return-applied"
            />
            <Field
              label={t('refund.rate', { to: currency, from: wallet.currency })}
              value={form.rate}
              onChangeText={(rate) => set({ rate })}
              keyboardType="decimal-pad"
              ltr
              error={errorFor('rate')}
              testID="income-return-rate"
            />
          </View>
        )}
        {editor.split && (
          <View style={styles.group} testID="income-return-lines">
            <Text style={[styles.title, { color: colors.text }]}>
              {t('incomeReturn.lines')} ({currency})
            </Text>
            <Text style={muted}>{t('incomeReturn.linesHint')}</Text>
            {editor.lines.map((line) => (
              <CurrencyAmountInput
                compact
                currency={currency}
                key={line.categoryId}
                label={line.categoryName ?? '—'}
                hint={t('incomeReturn.lineCan', { amount: money(line.returnableMinor) })}
                value={form.lines[line.categoryId] ?? ''}
                onChange={(text) => set({ lines: { ...form.lines, [line.categoryId]: text } })}
                keyboardType="decimal-pad"
                testID={`income-return-line-${line.categoryId}`}
              />
            ))}
            {leftMinor !== null && (
              <Text style={muted} accessibilityLiveRegion="polite" testID="income-return-left">
                {leftMinor === 0
                  ? t('incomeReturn.linesDone')
                  : leftMinor > 0
                    ? t('incomeReturn.linesLeft', { amount: money(leftMinor) })
                    : t('incomeReturn.linesOver', { amount: money(-leftMinor) })}
              </Text>
            )}
            {errorFor('lines') !== null && (
              <AlertText style={{ color: colors.expense }}>{errorFor('lines')}</AlertText>
            )}
          </View>
        )}
        <DateTimeField
          hijri
          label={t('chargeReturn.date')}
          value={form.localDateTime}
          onChange={(localDateTime) => set({ localDateTime })}
          display={form.localDateTime.replace('T', ' ')}
          error={errorFor('date')}
        />
        <Field
          label={t('chargeReturn.note')}
          value={form.note}
          onChangeText={(note) => set({ note })}
          multiline
          error={errorFor('note')}
          testID="income-return-note"
        />
      </View>

      {review !== null && (
        <Card>
          <View accessibilityLiveRegion="polite" testID="income-return-review">
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {t('chargeReturn.reviewTitle')}
            </Text>
            <Text style={{ color: colors.text }}>
              {review.affectsBalance
                ? t('chargeReturn.reviewCash', {
                    amount: money(review.amountMinor, review.walletCurrency),
                    wallet: review.walletName,
                  })
                : t('incomeReturn.reviewExcluded')}
            </Text>
            <Text style={{ color: colors.text }}>
              {t('chargeReturn.reviewIncome', { amount: money(review.appliedMinor) })}
            </Text>
            {editor.split && (
              <Text style={{ color: colors.text }} testID="income-return-review-lines">
                {t('incomeReturn.reviewLines', {
                  lines: review.lines
                    .map((l) => `${nameOf(l.categoryId)} ${money(l.amountMinor)}`)
                    .join(' · '),
                })}
              </Text>
            )}
            <Text style={{ color: colors.text }}>{t('incomeReturn.reviewKept')}</Text>
            <Text style={muted}>
              {t('chargeReturn.reviewLeft', { amount: money(review.returnableAfterMinor) })}
            </Text>
          </View>
        </Card>
      )}

      {problem !== null && !FIELD.includes(problem) && (
        <AlertText style={{ color: colors.expense }}>{t(messageOf(problem), { digits })}</AlertText>
      )}
      <View style={styles.actions}>
        {review === null ? (
          <Button
            label={t('chargeReturn.review')}
            testID="income-return-review-button"
            onPress={startReview}
          />
        ) : (
          <>
            <Button
              label={t('chargeReturn.confirm')}
              disabled={busy}
              testID="income-return-confirm"
              onPress={() => {
                setBusy(true);
                setProblem(null);
                saveIncomeReturn(deps, active, editor, form, key)
                  .then(() => {
                    toast.saved();
                    router.back();
                  })
                  .catch((e: unknown) => {
                    setReview(null);
                    setProblem(incomeReturnIssueOf(e));
                  })
                  .finally(() => setBusy(false));
              }}
            />
            <Button
              kind="secondary"
              label={t('chargeReturn.change')}
              testID="income-return-change"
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
