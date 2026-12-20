import {
  categoryPickerTree,
  openRecurringEditor,
  saveRecurringRule,
  scheduleFieldsFor,
  setRuleAsset,
  type EntryType,
  type RecurringEditor,
  type RecurringEndKind,
  type RecurringForm,
} from '@expense-planner/application';
import { ReminderField } from '../reminders/ReminderField.tsx';
import type { Priority, RecurringFrequency } from '@expense-planner/contracts';
import { normalizeSearchText } from '@expense-planner/domain';
import { SPACE, categoryLook, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { Field } from '../components/Field.tsx';
import { CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import { Screen } from '../components/Screen.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { editorRequestOf, recMessage, recProblemOf, ruleRoute, type RecProblem } from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { NamedSelector } from '../merchants/MerchantSelector.tsx';

const TYPES: readonly EntryType[] = ['expense', 'income', 'transfer'];
const FREQUENCIES: readonly RecurringFrequency[] = ['daily', 'weekly', 'monthly', 'yearly'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];
const ENDS: readonly RecurringEndKind[] = ['none', 'until', 'count'];
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const FIELD_PROBLEMS = new Set<RecProblem>([
  'title',
  'amount',
  'wallet',
  'destinationWallet',
  'category',
  'fee',
  'note',
  'interval',
  'weekdays',
  'dayOfMonth',
  'month',
  'startDate',
  'time',
  'endDate',
  'endCount',
  'effectiveDate',
  'automaticCrossCurrency',
]);

/** S20 rule editor, above the tabs: new, edit from a date, or "Make recurring" (EP-032). */
export function RuleEditorScreen({ params }: { params: Record<string, string | undefined> }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  // Read once: a draft handed over from S04 is taken from memory only once.
  const [request] = useState(() => editorRequestOf(params));
  const editor = useQuery({
    queryKey: ['recurring', 'editor', JSON.stringify(params)],
    queryFn: () => openRecurringEditor(deps, active, request),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('screen.S20')} testID="screen-S20-edit">
        <ScreenError
          message={t(recMessage(recProblemOf(editor.error)))}
          onRetry={() => void editor.refetch()}
        />
      </Screen>
    );
  }
  return <EditorForm editor={editor.data} />;
}

function EditorForm({ editor }: { editor: RecurringEditor }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<RecurringForm>(editor.form);
  const [problem, setProblem] = useState<RecProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<RecurringForm>) => setForm((f) => ({ ...f, ...changes }));
  // EP-042 part 2 (ADR-029): the asset a rule names; its generated income and expenses are
  // linked to it. A link posts nothing.
  const [assetId, setAssetId] = useState(editor.assetId ?? '');
  const isTransfer = form.type === 'transfer';
  const categories = form.type === 'transfer' ? [] : editor.categories[form.type];
  const source = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const crossCurrency =
    isTransfer && source && destination && source.currency !== destination.currency;
  const err = (field: RecProblem) => (problem === field ? t(recMessage(field)) : null);
  // Batch 2 (B2-3): the S04 pickers.
  const walletChoices: WalletChoice[] = editor.wallets.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
  }));
  const categoryNodes = categoryPickerTree(categories, { selectedId: form.categoryId || null });
  const byId = new Map(categories.map((o) => [o.category.id, o.category]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id);
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.color ?? null) : null,
    });
  };
  const errorOf = (field: RecProblem) => {
    const text = err(field);
    return text === null ? {} : { error: text };
  };

  return (
    <Screen
      title={t(editor.rule ? 'rec.editTitle' : 'rec.newTitle')}
      testID="screen-S20-edit"
      avoidKeyboard
    >
      <Text style={{ color: colors.textMuted }}>{t('rec.hint')}</Text>
      <Field
        label={t('rec.title')}
        value={form.title}
        onChangeText={(title) => set({ title })}
        error={err('title')}
        testID="rec-title"
      />
      <ChoiceList
        label={t('tx.type')}
        // An edit keeps the type, as the entries it records do.
        choices={TYPES.filter((type) => !editor.rule || type === form.type).map((type) => ({
          value: type,
          label: t(`tx.type.${type}`),
        }))}
        value={form.type}
        onChange={(v) => {
          const type = v as EntryType;
          set({ type, categoryId: '', priority: type === 'expense' ? form.priority : null });
        }}
        testID="rec-type"
      />
      <CurrencyAmountInput
        label={t('tx.amount')}
        value={form.amount}
        currency={source?.currency ?? ''}
        onChange={(amount) => set({ amount })}
        testID="rec-amount"
        {...errorOf('amount')}
      />
      <WalletSelector
        label={t(isTransfer ? 'tx.from' : 'tx.wallet')}
        wallets={walletChoices}
        value={form.walletId || null}
        onChange={(walletId) => set({ walletId })}
        testID="rec-wallet"
        {...errorOf('wallet')}
      />
      {isTransfer && (
        <>
          <WalletSelector
            label={t('tx.to')}
            wallets={walletChoices.filter((w) => w.id !== form.walletId)}
            value={form.destinationWalletId || null}
            onChange={(destinationWalletId) => set({ destinationWalletId })}
            testID="rec-destination"
            {...errorOf('destinationWallet')}
          />
          {crossCurrency && (
            <Text style={{ color: colors.textMuted }}>{t('rec.crossCurrency')}</Text>
          )}
          <Field
            label={t('tx.fee')}
            hint={t('tx.fee.hint')}
            value={form.fee}
            onChangeText={(fee) => set({ fee })}
            keyboardType="numbers-and-punctuation"
            ltr
            error={err('fee')}
            testID="rec-fee"
          />
        </>
      )}
      {!isTransfer && (
        <CategorySelector
          label={t('tx.category')}
          nodes={categoryNodes}
          value={form.categoryId || null}
          onChange={(categoryId) => set({ categoryId })}
          lookOf={lookOf}
          normalize={normalizeSearchText}
          testID="rec-category"
          {...errorOf('category')}
        />
      )}
      {form.type === 'expense' && (
        <ChoiceList
          label={t('tx.priority')}
          choices={[
            { value: '', label: t('priority.none') },
            ...PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) })),
          ]}
          value={form.priority ?? ''}
          onChange={(v) => set({ priority: (v || null) as Priority | null })}
          testID="rec-priority"
        />
      )}
      <Field
        label={t('tx.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        error={err('note')}
        testID="rec-note"
      />
      {!isTransfer && (editor.assets.length > 0 || assetId !== '') && (
        <NamedSelector
          label={t('tx.asset')}
          icon="gem"
          choices={editor.assets.map((a) => ({
            id: a.id,
            name: a.name,
            meta:
              a.disposal === null
                ? null
                : t(a.disposal.kind === 'sold' ? 'asset.state.sold' : 'asset.state.closed'),
          }))}
          value={assetId}
          noneLabel={t('tx.asset.none')}
          searchLabel={t('asset.search')}
          onChange={(id) => setAssetId(id ?? '')}
          testID="rec-asset"
        />
      )}
      {!isTransfer && (
        <View style={styles.switchRow}>
          <Text style={{ color: colors.text, flex: 1 }}>{t('tx.exclude')}</Text>
          <Switch
            accessibilityLabel={t('tx.exclude')}
            value={form.excludeFromBalance}
            onValueChange={(excludeFromBalance) => set({ excludeFromBalance })}
          />
        </View>
      )}
      <ChoiceList
        label={t('rec.frequency')}
        choices={FREQUENCIES.map((f) => ({ value: f, label: t(`rec.freq.${f}`) }))}
        value={form.frequency}
        onChange={(v) => set(scheduleFieldsFor(v as RecurringFrequency, form.startDate))}
        testID="rec-frequency"
      />
      <Field
        label={t('rec.interval')}
        hint={t('rec.interval.hint')}
        value={form.interval}
        onChangeText={(interval) => set({ interval })}
        keyboardType="number-pad"
        ltr
        error={err('interval')}
        testID="rec-interval"
      />
      {form.frequency === 'weekly' && (
        <>
          <CheckList
            label={t('rec.weekdays')}
            items={WEEKDAYS.map((d) => ({
              value: String(d),
              label: t(`weekday.${d}` as MessageKey),
            }))}
            selected={form.weekdays.map(String)}
            onToggle={(v) => {
              const d = Number(v);
              set({
                weekdays: form.weekdays.includes(d)
                  ? form.weekdays.filter((x) => x !== d)
                  : [...form.weekdays, d].sort((a, b) => a - b),
              });
            }}
            testID="rec-weekday"
          />
          {err('weekdays') && (
            <AlertText style={{ color: colors.expense }}>{err('weekdays')}</AlertText>
          )}
        </>
      )}
      {form.frequency === 'yearly' && (
        <ChoiceList
          label={t('rec.month')}
          choices={MONTHS.map((m) => ({ value: String(m), label: t(`month.${m}` as MessageKey) }))}
          value={form.month}
          onChange={(month) => set({ month })}
          error={err('month')}
          testID="rec-month"
        />
      )}
      {(form.frequency === 'monthly' || form.frequency === 'yearly') && (
        <Field
          label={t('rec.dayOfMonth')}
          hint={t('rec.dayOfMonth.hint')}
          value={form.dayOfMonth}
          onChangeText={(dayOfMonth) => set({ dayOfMonth })}
          keyboardType="number-pad"
          ltr
          error={err('dayOfMonth')}
          testID="rec-day"
        />
      )}
      <DateField
        hijri
        label={t('rec.start')}
        value={form.startDate}
        // The weekday, day and month follow a new start date.
        onChange={(startDate) =>
          set({ startDate, ...scheduleFieldsFor(form.frequency, startDate) })
        }
        testID="rec-start"
      />
      {err('startDate') && (
        <AlertText style={{ color: colors.expense }}>{err('startDate')}</AlertText>
      )}
      <Field
        label={t('rec.time')}
        hint={t('rec.time.hint')}
        value={form.localTime}
        onChangeText={(localTime) => set({ localTime })}
        keyboardType="numbers-and-punctuation"
        ltr
        error={err('time')}
        testID="rec-time"
      />
      <ChoiceList
        label={t('rec.end')}
        choices={ENDS.map((k) => ({ value: k, label: t(`rec.end.${k}`) }))}
        value={form.endKind}
        onChange={(v) => set({ endKind: v as RecurringEndKind })}
        testID="rec-end"
      />
      {form.endKind === 'until' && (
        <>
          <DateField
            hijri
            label={t('rec.endDate')}
            value={form.endDate}
            onChange={(endDate) => set({ endDate })}
            testID="rec-end-date"
          />
          {err('endDate') && (
            <AlertText style={{ color: colors.expense }}>{err('endDate')}</AlertText>
          )}
        </>
      )}
      {form.endKind === 'count' && (
        <Field
          label={t('rec.endCount')}
          hint={t('rec.endCount.hint')}
          value={form.endCount}
          onChangeText={(endCount) => set({ endCount })}
          keyboardType="number-pad"
          ltr
          error={err('endCount')}
          testID="rec-end-count"
        />
      )}
      <ChoiceList
        label={t('rec.mode')}
        choices={(crossCurrency ? (['confirm'] as const) : (['confirm', 'automatic'] as const)).map(
          (m) => ({ value: m, label: t(`rec.mode.${m}`) }),
        )}
        value={form.postingMode}
        onChange={(v) => set({ postingMode: v as RecurringForm['postingMode'] })}
        error={err('automaticCrossCurrency')}
        testID="rec-mode"
      />
      <Text style={{ color: colors.textMuted }}>{t('rec.mode.hint')}</Text>
      <ReminderField
        value={form.reminderDaysBefore}
        onChange={(reminderDaysBefore) => set({ reminderDaysBefore })}
        testID="rec-reminder"
      />
      {editor.rule && (
        <>
          <DateField
            hijri
            label={t('rec.effectiveFrom')}
            value={form.effectiveFrom}
            onChange={(effectiveFrom) => set({ effectiveFrom })}
            testID="rec-from"
          />
          <Text style={{ color: colors.textMuted }}>{t('rec.effectiveFrom.hint')}</Text>
          {err('effectiveDate') && (
            <AlertText style={{ color: colors.expense }}>{err('effectiveDate')}</AlertText>
          )}
        </>
      )}
      {problem !== null && !FIELD_PROBLEMS.has(problem) && (
        <AlertText style={{ color: colors.expense }}>{t(recMessage(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
        <Button
          label={t('common.save')}
          disabled={busy}
          testID="rec-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveRecurringRule(deps, active, editor, form)
              .then(async (rule) => {
                // Written right after the rule, as its own write (as a transaction's person is).
                if (!isTransfer || editor.assetId !== null) {
                  await setRuleAsset(deps, active, rule.id, isTransfer ? null : assetId || null);
                }
                return rule;
              })
              .then((rule) => {
                toast.saved();
                router.replace(ruleRoute(rule.id));
              })
              .catch((e: unknown) => setProblem(recProblemOf(e)))
              .finally(() => setBusy(false));
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.lg, gap: SPACE.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.lg },
});
