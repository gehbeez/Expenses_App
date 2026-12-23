// ADR-049 (EP-113) on Android, as on web: give back a paid charge on money lent. One return,
// from one wallet in the debt's currency, reviewed and then confirmed as one command. With several
// payments the user enters each part (P3). The rules live in `@expense-planner/application`.
import { CurrencyAmountInput } from '../components/premium.tsx';
import {
  chargeReturnEditor,
  chargeReturnIssueOf,
  chargeReturnPreview,
  saveChargeReturn,
  type ChargeReturnEditor,
  type ChargeReturnForm,
  type ChargeReturnIssue,
  type ChargeReturnPreview,
} from '@expense-planner/application';
import { currencyInfo } from '@expense-planner/contracts';
import { SPACE, TYPE, formatAmount, formatLocalDate, type MessageKey } from '@expense-planner/ui';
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
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';

const messageOf = (issue: ChargeReturnIssue): MessageKey =>
  `chargeReturn.error.${issue}` as MessageKey;

const FIELD: readonly ChargeReturnIssue[] = ['wallet', 'amount', 'parts', 'date', 'note'];

export function ChargeReturnScreen({ id, chargeId }: { id: string; chargeId: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'chargeReturn', id, chargeId, instance],
    queryFn: async () => {
      const found = await chargeReturnEditor(deps, active, id, chargeId);
      if (!found) throw new Error('nothing to return');
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('chargeReturn.title')} testID="screen-S15-charge-return">
        <ScreenError
          message={t('chargeReturn.error.notFound')}
          onRetry={() => void editor.refetch()}
        />
      </Screen>
    );
  }
  return <ChargeReturnFormView editor={editor.data} />;
}

function ChargeReturnFormView({ editor: loaded }: { editor: ChargeReturnEditor }) {
  // EP-109: the id the form opened with stays with what was typed.
  const editor = usePinned(loaded, ['refundId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<ChargeReturnForm>(editor.initial);
  const [review, setReview] = useState<ChargeReturnPreview | null>(null);
  const [problem, setProblem] = useState<ChargeReturnIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<ChargeReturnForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setReview(null);
  };
  const currency = editor.debt.currency;
  const digits = String(currencyInfo(currency).exponent);
  const money = (amountMinor: number) => formatAmount({ currency, amountMinor }, language).text;
  const several = editor.shares.length > 1;
  const leftMinor = ((): number | null => {
    if (!several) return null;
    try {
      const p = chargeReturnPreview(editor, form);
      return p.amountMinor - p.partsMinor;
    } catch {
      return null;
    }
  })();
  const errorFor = (...issues: ChargeReturnIssue[]) =>
    problem !== null && issues.includes(problem) ? t(messageOf(problem), { digits }) : null;
  const muted = [styles.caption, { color: colors.textMuted }];

  const startReview = () => {
    setProblem(null);
    try {
      const preview = chargeReturnPreview(editor, form);
      if (preview.overPaid) setProblem('overPaid');
      else if (preview.partsMinor !== preview.amountMinor) setProblem('parts');
      else setReview(preview);
    } catch (error) {
      setProblem(chargeReturnIssueOf(error));
    }
  };

  return (
    <Screen title={t('chargeReturn.title')} testID="screen-S15-charge-return" avoidKeyboard>
      <Text style={muted}>{t('chargeReturn.intro')}</Text>
      <Card>
        <Text style={{ color: colors.text }}>
          {t('chargeReturn.paid')}: {money(editor.paidMinor)}
        </Text>
        {editor.returnedMinor > 0 && (
          <Text style={muted}>
            {t('chargeReturn.returned')}: {money(editor.returnedMinor)}
          </Text>
        )}
        <Text style={muted} testID="charge-returnable">
          {t('chargeReturn.returnable')}: {money(editor.returnableMinor)}
        </Text>
      </Card>
      <View pointerEvents={review === null ? 'auto' : 'none'} style={styles.group}>
        <CurrencyAmountInput
          compact
          currency={currency}
          label={`${t('chargeReturn.amount')} (${currency})`}
          value={form.amount}
          onChange={(amount) => set({ amount })}
          keyboardType="decimal-pad"
          error={errorFor('amount')}
          testID="charge-return-amount"
        />
        <ChoiceList
          label={t('chargeReturn.wallet')}
          choices={editor.wallets.map((w) => ({ value: w.id, label: `${w.name} ${w.currency}` }))}
          value={form.walletId}
          onChange={(walletId) => set({ walletId })}
          testID="charge-return-wallet"
        />
        {errorFor('wallet') !== null && (
          <AlertText style={{ color: colors.expense }}>{errorFor('wallet')}</AlertText>
        )}
        {several && (
          <View style={styles.group} testID="charge-return-parts">
            <Text style={[styles.title, { color: colors.text }]}>{t('chargeReturn.parts')}</Text>
            <Text style={muted}>{t('chargeReturn.partsHint')}</Text>
            {editor.shares.map((share) => (
              <CurrencyAmountInput
                compact
                currency={currency}
                key={share.paymentId}
                label={t('chargeReturn.part', {
                  date: formatLocalDate(share.paymentLocalDate, language, dates),
                  wallet: share.paymentWalletName,
                })}
                hint={t('chargeReturn.partCan', { amount: money(share.returnableMinor) })}
                value={form.parts[share.paymentId] ?? ''}
                onChange={(text) => set({ parts: { ...form.parts, [share.paymentId]: text } })}
                keyboardType="decimal-pad"
                testID={`charge-return-part-${share.paymentId}`}
              />
            ))}
            {leftMinor !== null && (
              <Text style={muted} accessibilityLiveRegion="polite" testID="charge-return-left">
                {leftMinor === 0
                  ? t('chargeReturn.partsDone')
                  : leftMinor > 0
                    ? t('chargeReturn.partsLeft', { amount: money(leftMinor) })
                    : t('chargeReturn.partsOver', { amount: money(-leftMinor) })}
              </Text>
            )}
            {errorFor('parts') !== null && (
              <AlertText style={{ color: colors.expense }}>{errorFor('parts')}</AlertText>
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
          testID="charge-return-note"
        />
      </View>

      {review !== null && (
        <Card>
          <View accessibilityLiveRegion="polite" testID="charge-return-review">
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {t('chargeReturn.reviewTitle')}
            </Text>
            <Text style={{ color: colors.text }}>
              {t('chargeReturn.reviewCash', {
                amount: money(review.amountMinor),
                wallet: review.walletName,
              })}
            </Text>
            <Text style={{ color: colors.text }}>
              {t('chargeReturn.reviewIncome', { amount: money(review.amountMinor) })}
            </Text>
            <Text style={{ color: colors.text }}>{t('chargeReturn.reviewOwed')}</Text>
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
            testID="charge-return-review-button"
            onPress={startReview}
          />
        ) : (
          <>
            <Button
              label={t('chargeReturn.confirm')}
              disabled={busy}
              testID="charge-return-confirm"
              onPress={() => {
                setBusy(true);
                setProblem(null);
                saveChargeReturn(deps, active, editor, form, key)
                  .then(() => {
                    toast.saved();
                    router.back();
                  })
                  .catch((e: unknown) => {
                    setReview(null);
                    setProblem(chargeReturnIssueOf(e));
                  })
                  .finally(() => setBusy(false));
              }}
            />
            <Button
              kind="secondary"
              label={t('chargeReturn.change')}
              testID="charge-return-change"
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
