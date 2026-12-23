// EP-038 PR C: installment screens on Android (S15), as on web: buy in installments, a repayment
// schedule, early settlement and a charge, and the financing parts of the debt detail. The forms,
// previews and rules live in `@expense-planner/application`.
import { CurrencyAmountInput } from '../components/premium.tsx';
import {
  CHARGE_KINDS,
  DebtError,
  INSTALLMENT_FREQUENCIES,
  ScheduleError,
  categoryPickerTree,
  chargeEditor,
  correctPurchasePrice,
  debtIssueOf,
  earlySettlementFormPreview,
  earlySettlementScreen,
  installmentPurchaseEditor,
  installmentPurchasePreview,
  parseDebtAmount,
  previewSchedule,
  rebatableCharges,
  rebateDebtCharge,
  respreadAndSave,
  respreadPreview,
  saveCharge,
  saveEarlySettlement,
  saveInstallmentPurchase,
  saveSchedule,
  scheduleEditor,
  voidDebtCharge,
  type CategoryOption,
  type ChargeEditor,
  type DebtDetail,
  type DebtIssue,
  type EarlySettlementForm,
  type EarlySettlementScreen as Settlement,
  type InstallmentFrequency,
  type InstallmentPrefill,
  type InstallmentPurchaseEditor,
  type InstallmentPurchaseForm,
  type ScheduleEditor,
  type ScheduleIssue,
  ASSET_KINDS,
} from '@expense-planner/application';
import type { AssetKind, CurrencyCode } from '@expense-planner/contracts';
import { assetRoute } from '../assets/parts.ts';
import { localDateOf, normalizeSearchText } from '@expense-planner/domain';
import {
  SPACE,
  TYPE,
  categoryLook,
  formatAmount,
  formatLocalDate,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { CategorySelector } from '../components/selectors.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { ReminderField } from '../reminders/ReminderField.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { chargeRoute, debtMessageOf, scheduleRoute, settleRoute } from './parts.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

const scheduleMessageOf = (issue: ScheduleIssue): MessageKey =>
  `schedule.error.${issue}` as MessageKey;

function useMoney(currency: CurrencyCode | null) {
  const { language } = useLanguage();
  return (amountMinor: number) =>
    currency === null ? '' : formatAmount({ currency, amountMinor }, language).text;
}

function Line({ label, value, testID }: { label: string; value: ReactNode; testID?: string }) {
  const colors = useTheme();
  return (
    <View style={styles.line} testID={testID}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      <Text style={{ color: colors.text }}>{value}</Text>
    </View>
  );
}

function Loading({
  title,
  failed,
  onRetry,
}: {
  title: string;
  failed: boolean;
  onRetry: () => void;
}) {
  const { t } = useLanguage();
  if (!failed) return <Screen title={t('common.loading')}>{null}</Screen>;
  return (
    <Screen title={title} testID="screen-S15-installments">
      <ScreenError message={t('debt.error.notFound')} onRetry={onRetry} />
    </Screen>
  );
}

function useCategoryField(options: readonly CategoryOption[], selectedId: string) {
  const nodes = categoryPickerTree(options, { selectedId: selectedId || null });
  const byId = new Map(options.map((o) => [o.category.id, o.category]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id);
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.color ?? null) : null,
    });
  };
  return { nodes, lookOf };
}

// ---------------------------------------------------------------------------------------------
// Buy in installments
// ---------------------------------------------------------------------------------------------

export function InstallmentPurchaseScreen({ prefill }: { prefill: InstallmentPrefill }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'installments', JSON.stringify(prefill), instance],
    queryFn: () => installmentPurchaseEditor(deps, active, prefill),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (!editor.data) {
    return (
      <Loading
        title={t('inst.title')}
        failed={editor.isError}
        onRetry={() => void editor.refetch()}
      />
    );
  }
  return <InstallmentPurchaseFormView editor={editor.data} />;
}

function InstallmentPurchaseFormView({ editor: loaded }: { editor: InstallmentPurchaseEditor }) {
  const editor = usePinned(loaded, [
    'transactionId',
    'debtId',
    'assetId',
    'settlementId',
    'movementId',
    'chargeIds',
  ]);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<InstallmentPurchaseForm>(editor.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<InstallmentPurchaseForm>) => setForm((f) => ({ ...f, ...changes }));
  const preview = installmentPurchasePreview(editor, form);
  const money = useMoney(preview.currency);
  const category = useCategoryField(editor.expenseCategories, form.categoryId);
  const err = (...issues: DebtIssue[]) =>
    problem !== null && issues.includes(problem) ? t(debtMessageOf(problem)) : null;
  const errOf = (...issues: DebtIssue[]) => {
    const text = err(...issues);
    return text === null ? {} : { error: text };
  };
  const handled: DebtIssue[] = [
    'note',
    'category',
    'amount',
    'wallet',
    'date',
    'counterparty',
    'downPayment',
    'downPaymentTooLarge',
    'charge',
    'schedule',
    'dueDate',
    'interest',
    'assetName',
    'ownership',
  ];
  const first = preview.items?.[0];
  const last = preview.items?.at(-1);
  const updateCharge = (n: number, changes: Partial<InstallmentPurchaseForm['charges'][number]>) =>
    set({ charges: form.charges.map((x, i) => (i === n ? { ...x, ...changes } : x)) });

  return (
    <Screen title={t('inst.title')} testID="screen-S15-installments" avoidKeyboard>
      <View style={styles.switchRow}>
        <Text style={{ color: colors.text, flex: 1 }}>{t('inst.asAsset')}</Text>
        <Switch
          accessibilityLabel={t('inst.asAsset')}
          value={form.asAsset}
          onValueChange={(asAsset) => set({ asAsset })}
          testID="inst-as-asset"
        />
      </View>
      {form.asAsset && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inst.asAssetHint')}</Text>
      )}
      <Field
        label={t(form.asAsset ? 'inst.assetName' : 'inst.whatBought')}
        value={form.description}
        onChangeText={(description) => set({ description })}
        error={err('note', 'assetName')}
        testID="inst-what"
      />
      {form.asAsset && (
        <>
          <ChoiceList
            label={t('asset.kind')}
            choices={ASSET_KINDS.map((kind) => ({ value: kind, label: t(`asset.kind.${kind}`) }))}
            value={form.assetKind}
            onChange={(assetKind) => set({ assetKind: assetKind as AssetKind })}
            testID="inst-asset-kind"
          />
          <Field
            label={t('asset.ownership.yours')}
            value={form.ownership}
            onChangeText={(ownership) => set({ ownership })}
            keyboardType="decimal-pad"
            ltr
            error={err('ownership')}
            testID="inst-ownership"
          />
        </>
      )}
      <CurrencyAmountInput
        compact
        currency={preview.currency ?? ''}
        label={t('inst.price')}
        value={form.amount}
        onChange={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        error={err('amount')}
        testID="inst-price"
      />
      {!form.asAsset && (
        <CategorySelector
          label={t('inst.category')}
          nodes={category.nodes}
          value={form.categoryId || null}
          onChange={(categoryId) => set({ categoryId })}
          lookOf={category.lookOf}
          normalize={normalizeSearchText}
          testID="inst-category"
          {...errOf('category')}
        />
      )}
      <ChoiceList
        label={t('inst.wallet')}
        choices={editor.wallets.map((w) => ({ value: w.id, label: `${w.name} ${w.currency}` }))}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        error={err('wallet')}
        testID="inst-wallet"
      />
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inst.walletHint')}</Text>
      <DateTimeField
        hijri
        label={t('inst.date')}
        value={form.localDateTime}
        onChange={(localDateTime) => set({ localDateTime })}
        display={form.localDateTime.replace('T', ' ')}
        error={err('date')}
      />
      {editor.people.length > 0 && (
        <ChoiceList
          label={t('debt.person')}
          choices={[
            { value: '', label: '—' },
            ...editor.people.map((p) => ({ value: p.id, label: p.name })),
          ]}
          value={form.personId}
          onChange={(personId) => set({ personId })}
          testID="inst-person"
        />
      )}
      {form.personId === '' && (
        <Field
          label={t('inst.provider')}
          hint={t('inst.providerHint')}
          value={form.counterpartyName}
          onChangeText={(counterpartyName) => set({ counterpartyName })}
          error={err('counterparty')}
          testID="inst-provider"
        />
      )}
      <CurrencyAmountInput
        compact
        currency={preview.currency ?? ''}
        label={t('inst.downPayment')}
        value={form.downPayment}
        onChange={(downPayment) => set({ downPayment })}
        keyboardType="decimal-pad"
        error={err('downPayment', 'downPaymentTooLarge')}
        testID="inst-down"
      />

      <Card>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {t('inst.charges')}
        </Text>
        {form.charges.map((c, n) => (
          <View key={n} style={styles.group} testID="inst-charge">
            <ChoiceList
              label={t('inst.chargeKind')}
              choices={CHARGE_KINDS.map((k) => ({ value: k, label: t(`inst.chargeKind.${k}`) }))}
              value={c.kind}
              onChange={(kind) => updateCharge(n, { kind: kind as typeof c.kind })}
              testID={`inst-charge-kind-${String(n)}`}
            />
            <CurrencyAmountInput
              compact
              currency={preview.currency ?? ''}
              label={t('inst.chargeAmount')}
              value={c.amount}
              onChange={(amount) => updateCharge(n, { amount })}
              keyboardType="decimal-pad"
              testID={`inst-charge-amount-${String(n)}`}
            />
            <ChoiceList
              label={t('inst.chargeHow')}
              choices={[
                { value: 'added', label: t('inst.chargeAdded') },
                { value: 'now', label: t('inst.chargePaidNow') },
              ]}
              value={c.addedToDebt ? 'added' : 'now'}
              onChange={(how) => updateCharge(n, { addedToDebt: how === 'added' })}
              testID={`inst-charge-how-${String(n)}`}
            />
            <Button
              kind="secondary"
              label={t('inst.removeCharge')}
              onPress={() => set({ charges: form.charges.filter((_, i) => i !== n) })}
            />
          </View>
        ))}
        {err('charge') !== null && (
          <AlertText style={{ color: colors.expense }}>{err('charge')}</AlertText>
        )}
        {form.charges.length < 10 && (
          <Button
            kind="secondary"
            label={t('inst.addCharge')}
            testID="inst-add-charge"
            onPress={() =>
              set({
                charges: [
                  ...form.charges,
                  {
                    kind: 'administrative',
                    amount: '',
                    addedToDebt: true,
                    categoryId: editor.feesCategoryId,
                  },
                ],
              })
            }
          />
        )}
      </Card>

      <Card>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {t('inst.schedule')}
        </Text>
        <Field
          label={t('inst.count')}
          value={form.count}
          onChangeText={(count) => set({ count })}
          keyboardType="number-pad"
          ltr
          error={err('schedule')}
          testID="inst-count"
        />
        <ChoiceList
          label={t('inst.frequency')}
          choices={INSTALLMENT_FREQUENCIES.map((f) => ({
            value: f,
            label: t(`inst.frequency.${f}`),
          }))}
          value={form.frequency}
          onChange={(frequency) => set({ frequency: frequency as InstallmentFrequency })}
          testID="inst-frequency"
        />
        <DateField
          hijri
          label={t('inst.firstDue')}
          value={form.firstDueDate}
          onChange={(firstDueDate) => set({ firstDueDate })}
          testID="inst-first"
        />
        {err('dueDate') !== null && (
          <AlertText style={{ color: colors.expense }}>{err('dueDate')}</AlertText>
        )}
        <CurrencyAmountInput
          compact
          currency={preview.currency ?? ''}
          label={t('inst.interest')}
          hint={t('inst.interestHint')}
          value={form.interestPerInstallment}
          onChange={(interestPerInstallment) => set({ interestPerInstallment })}
          keyboardType="decimal-pad"
          error={err('interest')}
          testID="inst-interest"
        />
        <ReminderField
          testID="inst-reminder"
          value={form.reminderDaysBefore}
          onChange={(reminderDaysBefore) => set({ reminderDaysBefore })}
        />
      </Card>

      {preview.currency !== null && preview.priceMinor !== null && (
        <Card>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('inst.summary')}
          </Text>
          <Line label={t('inst.summary.price')} value={money(preview.priceMinor)} />
          <Line label={t('inst.summary.down')} value={money(preview.downPaymentMinor)} />
          {preview.financedMinor !== null && (
            <Line label={t('inst.summary.financed')} value={money(preview.financedMinor)} />
          )}
          {preview.chargesAddedMinor > 0 && (
            <Line label={t('inst.summary.chargesAdded')} value={money(preview.chargesAddedMinor)} />
          )}
          {preview.chargesPaidMinor > 0 && (
            <Line label={t('inst.summary.chargesPaid')} value={money(preview.chargesPaidMinor)} />
          )}
          {preview.obligationMinor !== null && (
            <Line
              label={t('inst.summary.obligation')}
              value={money(preview.obligationMinor)}
              testID="inst-obligation"
            />
          )}
          {first && last && (
            <Line
              label={t('inst.summary.installment')}
              value={`${money(first.expectedPrincipalMinor)} · ${formatLocalDate(
                first.dueDate,
                language,
                dates,
              )} – ${formatLocalDate(last.dueDate, language, dates)}`}
              testID="inst-each"
            />
          )}
          {preview.expectedInterestMinor > 0 && (
            <Line
              label={t('inst.summary.expectedInterest')}
              value={money(preview.expectedInterestMinor)}
            />
          )}
          <Line label={t('inst.summary.paidToday')} value={money(preview.paidTodayMinor)} />
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inst.expenseNote')}</Text>
        </Card>
      )}
      {problem !== null && !handled.includes(problem) && (
        <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          label={t('inst.save')}
          disabled={busy}
          testID="inst-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveInstallmentPurchase(deps, active, editor, form, key)
              .then((debt) => {
                toast.saved();
                router.replace({ pathname: '/debt', params: { id: debt.id } });
              })
              .catch((e: unknown) => setProblem(debtIssueOf(e)))
              .finally(() => setBusy(false));
          }}
        />
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

// ---------------------------------------------------------------------------------------------
// Repayment schedule
// ---------------------------------------------------------------------------------------------

export function ScheduleScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['debts', 'schedule', id],
    queryFn: async () => {
      const found = await scheduleEditor(deps, active, id);
      if (!found) throw new DebtError('nothingOwed', `debt ${id} takes no schedule`);
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (!editor.data) {
    return (
      <Loading
        title={t('inst.scheduleTitle')}
        failed={editor.isError}
        onRetry={() => void editor.refetch()}
      />
    );
  }
  return <ScheduleFormView editor={editor.data} />;
}

function ScheduleFormView({ editor }: { editor: ScheduleEditor }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const money = useMoney(editor.debt.currency);
  const [count, setCount] = useState('12');
  const [frequency, setFrequency] = useState<InstallmentFrequency>('monthly');
  const [first, setFirst] = useState('');
  const [interest, setInterest] = useState('');
  const [problem, setProblem] = useState<ScheduleIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const respread = respreadPreview(editor);
  const done = () => {
    toast.saved();
    router.back();
  };
  const fail = (e: unknown) =>
    setProblem(
      e instanceof ScheduleError
        ? e.issue
        : debtIssueOf(e) === 'conflict'
          ? 'conflict'
          : 'notFound',
    );
  const interestMinor = interest.trim() === '' ? null : parseDebtAmount(editor.debt, interest);
  const items =
    /^\d{4}-\d{2}-\d{2}$/.test(first) && Number.isInteger(Number(count)) && Number(count) >= 1
      ? previewSchedule(editor, {
          firstDueDate: first,
          count: Number(count),
          frequency,
          interestPerItemMinor: interestMinor,
        })
      : null;

  return (
    <Screen title={t('inst.scheduleTitle')} testID="screen-S15-schedule" avoidKeyboard>
      <Text style={{ color: colors.textMuted }} testID="schedule-needed">
        {t('inst.scheduleNeeded', { amount: money(editor.neededMinor) })}
      </Text>
      {respread && (
        <Card>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('inst.lower')}
          </Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inst.lowerHint')}</Text>
          <Text style={{ color: colors.text }}>
            {t('inst.lowerConfirm', {
              count: String(respread.length),
              amount: money(respread[0]!.expectedPrincipalMinor),
              date: formatLocalDate(respread.at(-1)!.dueDate, language, dates),
            })}
          </Text>
          <Button
            label={t('inst.planAgain')}
            disabled={busy}
            testID="schedule-respread"
            onPress={() => {
              setBusy(true);
              setProblem(null);
              respreadAndSave(deps, active, editor, 'adjusted')
                .then(done)
                .catch(fail)
                .finally(() => setBusy(false));
            }}
          />
        </Card>
      )}
      <Card>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {t('inst.addSchedule')}
        </Text>
        <Field
          label={t('inst.count')}
          value={count}
          onChangeText={setCount}
          keyboardType="number-pad"
          ltr
          testID="schedule-count"
        />
        <ChoiceList
          label={t('inst.frequency')}
          choices={INSTALLMENT_FREQUENCIES.map((f) => ({
            value: f,
            label: t(`inst.frequency.${f}`),
          }))}
          value={frequency}
          onChange={(f) => setFrequency(f as InstallmentFrequency)}
          testID="schedule-frequency"
        />
        <DateField
          hijri
          label={t('inst.firstDue')}
          value={first}
          onChange={setFirst}
          testID="schedule-first"
        />
        <CurrencyAmountInput
          compact
          currency={editor.debt.currency}
          label={t('inst.interest')}
          value={interest}
          onChange={setInterest}
          keyboardType="decimal-pad"
          testID="schedule-interest"
        />
        {items?.map((item, n) => (
          <Line
            key={item.dueDate + String(n)}
            label={`${t('inst.row', { n: String(n + 1) })} · ${formatLocalDate(item.dueDate, language, dates)}`}
            value={money(item.expectedPrincipalMinor)}
          />
        ))}
        {problem !== null && (
          <AlertText style={{ color: colors.expense }}>{t(scheduleMessageOf(problem))}</AlertText>
        )}
        <Button
          label={t('inst.saveSchedule')}
          disabled={busy}
          testID="schedule-save"
          onPress={() => {
            if (!items) {
              setProblem('empty');
              return;
            }
            setBusy(true);
            setProblem(null);
            saveSchedule(deps, active, editor, {
              frequency,
              reason: editor.versions.length === 0 ? 'created' : 'adjusted',
              items,
            })
              .then(done)
              .catch(fail)
              .finally(() => setBusy(false));
          }}
        />
      </Card>
    </Screen>
  );
}

// ---------------------------------------------------------------------------------------------
// Early settlement
// ---------------------------------------------------------------------------------------------

export function EarlySettlementScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const screen = useQuery({
    queryKey: ['debts', 'settle', id, instance],
    queryFn: async () => {
      const found = await earlySettlementScreen(deps, active, id);
      if (!found) throw new DebtError('nothingOwed', `debt ${id} owes nothing`);
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (!screen.data) {
    return (
      <Loading
        title={t('settle.title')}
        failed={screen.isError}
        onRetry={() => void screen.refetch()}
      />
    );
  }
  return <EarlySettlementFormView screen={screen.data} />;
}

function EarlySettlementFormView({ screen }: { screen: Settlement }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const { debt } = screen.editor;
  const money = useMoney(debt.currency);
  const [form, setForm] = useState<EarlySettlementForm>(screen.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<EarlySettlementForm>) => setForm((f) => ({ ...f, ...changes }));
  const preview = earlySettlementFormPreview(screen, form);

  return (
    <Screen title={t('settle.title')} testID="screen-S15-settle" avoidKeyboard>
      <ChoiceList
        label={t('settle.wallet')}
        choices={screen.wallets.map((w) => ({ value: w.id, label: w.name }))}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        testID="settle-wallet"
      />
      {screen.charges.map((c) => (
        <CurrencyAmountInput
          compact
          currency={debt.currency}
          key={c.chargeId}
          label={t('settle.rebateFor', { kind: t(`inst.chargeKind.${c.kind}`) })}
          hint={t('inst.rebateLeft', { amount: money(c.leftMinor) })}
          value={form.rebates[c.chargeId] ?? ''}
          onChange={(v) => set({ rebates: { ...form.rebates, [c.chargeId]: v } })}
          keyboardType="decimal-pad"
          testID={`settle-rebate-${c.chargeId}`}
        />
      ))}
      <CurrencyAmountInput
        compact
        currency={debt.currency}
        label={t('settle.discount')}
        hint={t('settle.discountHint')}
        value={form.discount}
        onChange={(discount) => set({ discount })}
        keyboardType="decimal-pad"
        testID="settle-discount"
      />
      {form.discount.trim() !== '' && (
        <Field
          label={t('settle.discountReason')}
          value={form.discountReason}
          onChangeText={(discountReason) => set({ discountReason })}
          testID="settle-reason"
        />
      )}
      <CurrencyAmountInput
        compact
        currency={debt.currency}
        label={t('settle.fee')}
        value={form.fee}
        onChange={(fee) => set({ fee })}
        keyboardType="decimal-pad"
        testID="settle-fee"
      />
      {form.fee.trim() !== '' && (
        <ChoiceList
          label={t('settle.feeCategory')}
          choices={screen.expenseCategories.map((o) => ({
            value: o.category.id,
            label: o.fullName,
          }))}
          value={form.feeCategoryId}
          onChange={(feeCategoryId) => set({ feeCategoryId })}
          testID="settle-fee-category"
        />
      )}
      <DateTimeField
        hijri
        label={t('settle.date')}
        value={form.localDateTime}
        onChange={(localDateTime) => set({ localDateTime })}
        display={form.localDateTime.replace('T', ' ')}
      />
      {preview ? (
        <Card>
          <Line label={t('settle.owed')} value={money(preview.owedMinor)} />
          {preview.rebateMinor > 0 && (
            <Line label={t('inst.rebates')} value={money(preview.rebateMinor)} />
          )}
          {preview.discountMinor > 0 && (
            <Line label={t('settle.discount')} value={money(preview.discountMinor)} />
          )}
          {preview.feeMinor > 0 && <Line label={t('settle.fee')} value={money(preview.feeMinor)} />}
          <Line
            label={t('settle.final')}
            value={money(preview.finalPaymentMinor)}
            testID="settle-final"
          />
          <Line label={t('settle.walletChange')} value={money(preview.walletChangeMinor)} />
          <Line label={t('settle.remaining')} value={money(preview.remainingAfterMinor)} />
        </Card>
      ) : (
        <AlertText style={{ color: colors.expense }}>{t('settle.invalid')}</AlertText>
      )}
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          label={t('settle.confirm')}
          disabled={busy || !preview}
          testID="settle-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveEarlySettlement(deps, active, screen, form, key)
              .then(() => {
                toast.saved();
                router.back();
              })
              .catch((e: unknown) => setProblem(debtIssueOf(e)))
              .finally(() => setBusy(false));
          }}
        />
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

// ---------------------------------------------------------------------------------------------
// A charge on a debt
// ---------------------------------------------------------------------------------------------

export function ChargeScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'charge', id, instance],
    queryFn: async () => {
      const found = await chargeEditor(deps, active, id);
      if (!found) throw new DebtError('chargeReceivable', `debt ${id} takes no charge`);
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (!editor.data) {
    return (
      <Loading
        title={t('charge.title')}
        failed={editor.isError}
        onRetry={() => void editor.refetch()}
      />
    );
  }
  return <ChargeFormView editor={editor.data} />;
}

function ChargeFormView({ editor: loaded }: { editor: ChargeEditor }) {
  const editor = usePinned(loaded, ['chargeId', 'transactionId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState(editor.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<typeof form>) => setForm((f) => ({ ...f, ...changes }));
  const category = useCategoryField(editor.expenseCategories, form.categoryId);
  return (
    <Screen title={t('charge.title')} testID="screen-S15-charge" avoidKeyboard>
      <ChoiceList
        label={t('inst.chargeKind')}
        choices={CHARGE_KINDS.map((k) => ({ value: k, label: t(`inst.chargeKind.${k}`) }))}
        value={form.kind}
        onChange={(kind) => set({ kind: kind as typeof form.kind })}
        testID="charge-kind"
      />
      <CurrencyAmountInput
        compact
        currency={editor.debt.currency}
        label={t('inst.chargeAmount')}
        value={form.amount}
        onChange={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        error={problem === 'amount' ? t(debtMessageOf(problem)) : null}
        testID="charge-amount"
      />
      <ChoiceList
        label={t('inst.chargeHow')}
        choices={[
          { value: 'added', label: t('inst.chargeAdded') },
          { value: 'now', label: t('inst.chargePaidNow') },
        ]}
        value={form.addedToDebt ? 'added' : 'now'}
        onChange={(how) => set({ addedToDebt: how === 'added' })}
        testID="charge-how"
      />
      <ChoiceList
        label={t('inst.wallet')}
        choices={editor.wallets.map((w) => ({ value: w.id, label: w.name }))}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        testID="charge-wallet"
      />
      <CategorySelector
        label={t('inst.category')}
        nodes={category.nodes}
        value={form.categoryId || null}
        onChange={(categoryId) => set({ categoryId })}
        lookOf={category.lookOf}
        normalize={normalizeSearchText}
        testID="charge-category"
      />
      <DateTimeField
        hijri
        label={t('settle.date')}
        value={form.localDateTime}
        onChange={(localDateTime) => set({ localDateTime })}
        display={form.localDateTime.replace('T', ' ')}
      />
      {problem !== null && problem !== 'amount' && (
        <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          label={t('charge.save')}
          disabled={busy}
          testID="charge-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveCharge(deps, active, editor, form, key)
              .then(() => {
                toast.saved();
                router.back();
              })
              .catch((e: unknown) => setProblem(debtIssueOf(e)))
              .finally(() => setBusy(false));
          }}
        />
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

// ---------------------------------------------------------------------------------------------
// Debt detail parts (S15)
// ---------------------------------------------------------------------------------------------

/** The installment actions a debt allows. */
export function InstallmentActions({ detail }: { detail: DebtDetail }) {
  const { t } = useLanguage();
  const router = useRouter();
  const { debt } = detail.summary;
  if (debt.status !== 'posted' || debt.writeOff !== null) return null;
  const owes = detail.summary.outstandingMinor > 0;
  return (
    <>
      {owes && (
        <Button
          kind="secondary"
          label={t('inst.settleEarly')}
          testID="debt-settle"
          onPress={() => router.push(settleRoute(debt.id))}
        />
      )}
      {owes && (
        <Button
          kind="secondary"
          label={detail.schedule ? t('inst.lower') : t('inst.addSchedule')}
          testID="debt-schedule"
          onPress={() => router.push(scheduleRoute(debt.id))}
        />
      )}
      {debt.direction === 'payable' && (
        <Button
          kind="secondary"
          label={t('charge.title')}
          testID="debt-add-charge"
          onPress={() => router.push(chargeRoute(debt.id))}
        />
      )}
    </>
  );
}

type DetailDialog = { kind: 'correct' } | { kind: 'rebate'; chargeId: string; leftMinor: number };

export function InstallmentSections({ detail }: { detail: DebtDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { debt } = detail.summary;
  const money = useMoney(debt.currency);
  const [dialog, setDialog] = useState<DetailDialog | null>(null);
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    work()
      .then(() => {
        setDialog(null);
        void queryClient.invalidateQueries({ queryKey: ['debts'] });
      })
      .catch((e: unknown) => setProblem(debtIssueOf(e)))
      .finally(() => setBusy(false));
  };
  const f = detail.financing;
  const s = detail.schedule;
  const open = debt.status === 'posted' && debt.writeOff === null;
  const date = (d: string) => formatLocalDate(d, language, dates);
  const paidTotal = f
    ? f.downPaymentMinor + f.repaymentsMinor + f.chargesPaidMinor
    : detail.summary.settledMinor;

  return (
    <>
      {f && (
        <Card>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('inst.breakdown')}
          </Text>
          {detail.purchase && (
            <Button
              kind="secondary"
              label={detail.purchase.note ?? t('inst.openPurchase')}
              testID="financing-purchase"
              onPress={() =>
                router.push({
                  pathname: '/transaction',
                  params: { type: 'transaction', id: detail.purchase!.id },
                })
              }
            />
          )}
          {detail.sourceAsset && (
            <Button
              kind="secondary"
              label={`${t('inst.asset')}: ${detail.sourceAsset.name}`}
              testID="debt-source-asset"
              onPress={() => router.push(assetRoute(detail.sourceAsset!.id))}
            />
          )}
          {/* EP-117: a financed asset's debt holds the financed principal only; its full price
              and down payment are on the asset (S33). */}
          {!detail.sourceAsset && (
            <>
              <Line label={t('inst.summary.price')} value={money(f.originalPriceMinor)} />
              <Line label={t('inst.summary.down')} value={money(f.downPaymentMinor)} />
            </>
          )}
          <Line label={t('inst.summary.financed')} value={money(f.originalFinancedMinor)} />
          {f.chargesAddedMinor > 0 && (
            <Line label={t('inst.summary.chargesAdded')} value={money(f.chargesAddedMinor)} />
          )}
          <Line label={t('inst.summary.obligation')} value={money(f.originalObligationMinor)} />
          <Line label={t('inst.totalPaid')} value={money(paidTotal)} testID="financing-paid" />
          <Line label={t('inst.repayments')} value={money(f.repaymentsMinor)} />
          {(f.rebatesMinor > 0 || f.correctionsMinor !== 0) && (
            <Line label={t('inst.rebates')} value={money(f.correctionsMinor - f.rebatesMinor)} />
          )}
          {f.refundsOffDebtMinor > 0 && (
            <Line
              label={t('inst.refundsOffDebt')}
              value={money(f.refundsOffDebtMinor)}
              testID="financing-returns"
            />
          )}
          {f.forgivenMinor > 0 && (
            <Line
              label={t('inst.forgiven')}
              value={money(f.forgivenMinor)}
              testID="financing-forgiven"
            />
          )}
          {f.writtenOffMinor > 0 && (
            <Line label={t('inst.writtenOff')} value={money(f.writtenOffMinor)} />
          )}
          <Line label={t('inst.owed')} value={money(f.owedMinor)} testID="financing-owed" />
          {s && s.remainingInterestMinor > 0 && (
            <>
              <Line label={t('inst.remainingInterest')} value={money(s.remainingInterestMinor)} />
              <Line
                label={t('inst.remainingPayable')}
                value={money(f.owedMinor + s.remainingInterestMinor)}
              />
            </>
          )}
          {open && detail.purchase && (
            <Button
              kind="secondary"
              label={t('inst.correct')}
              testID="financing-correct"
              onPress={() => {
                setAmount('');
                setDialog({ kind: 'correct' });
              }}
            />
          )}
        </Card>
      )}

      {s && (
        <Card>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('inst.scheduleTitle')}
          </Text>
          <Text style={{ color: colors.text }} testID="schedule-progress">
            {t('inst.progress', { paid: String(s.paidCount), count: String(s.rows.length) })}
          </Text>
          {s.next && (
            <Text style={{ color: colors.text }} testID="schedule-next">
              {t('inst.next', {
                amount: money(s.next.remainingMinor),
                date: date(s.next.item.dueDate),
              })}
            </Text>
          )}
          {s.needsUpdate && open && (
            <View testID="schedule-needs-update">
              <AlertText style={{ color: colors.warning }}>{t('inst.needsUpdate')}</AlertText>
              <Button
                kind="secondary"
                label={t('inst.planAgain')}
                onPress={() => router.push(scheduleRoute(debt.id))}
              />
            </View>
          )}
          {open && s.paidCount > 0 && (
            <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inst.keepHint')}</Text>
          )}
          {s.rows.map((row, n) => (
            <View
              key={row.item.id}
              style={[styles.row, { borderColor: colors.border }]}
              testID={`schedule-row-${row.status}`}
            >
              <Text style={{ color: colors.text }}>
                {t('inst.row', { n: String(n + 1) })} · {date(row.item.dueDate)} ·{' '}
                {money(row.item.expectedPrincipalMinor)}
              </Text>
              <Text
                style={[
                  styles.caption,
                  { color: row.status === 'overdue' ? colors.warning : colors.textMuted },
                ]}
              >
                {t(`inst.status.${row.status}`)}
                {row.status === 'partlyPaid'
                  ? ` · ${t('inst.rowPaid', {
                      paid: money(row.paidMinor),
                      expected: money(row.item.expectedPrincipalMinor),
                    })}`
                  : ''}
              </Text>
            </View>
          ))}
          {s.versions.length > 1 &&
            s.versions.map(({ version }) => (
              <Text key={version.id} style={[styles.caption, { color: colors.textMuted }]}>
                {t('inst.version', {
                  n: String(version.number),
                  date: date(version.effectiveDate),
                })}{' '}
                · {t(`inst.reason.${version.reason}`)}
              </Text>
            ))}
        </Card>
      )}

      {(debt.charges ?? []).length > 0 && (
        <Card>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('inst.chargesTitle')}
          </Text>
          {(debt.charges ?? []).map((c) => {
            const rebated = c.rebates.reduce((sum, r) => sum + r.amountMinor, 0);
            const left = rebatableCharges(debt).find((x) => x.chargeId === c.id);
            return (
              <View
                key={c.id}
                style={[styles.row, { borderColor: colors.border }]}
                testID="charge-row"
              >
                <Text style={{ color: colors.text }}>
                  {t(`inst.chargeKind.${c.kind}`)} · {money(c.amountMinor)}
                </Text>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {date(c.occurredLocalDate)} ·{' '}
                  {c.addedToDebt ? t('inst.chargeAddedTag') : t('inst.chargePaidTag')}
                  {rebated > 0 ? ` · ${t('inst.chargeRebated', { amount: money(rebated) })}` : ''}
                  {c.status === 'void' ? ` · ${t('debt.payment.voided')}` : ''}
                </Text>
                {open && c.status === 'posted' && (
                  <View style={styles.inline}>
                    {left && (
                      <Button
                        kind="secondary"
                        size="compact"
                        label={t('inst.rebate')}
                        testID="charge-rebate"
                        onPress={() => {
                          setAmount('');
                          setDialog({ kind: 'rebate', chargeId: c.id, leftMinor: left.leftMinor });
                        }}
                      />
                    )}
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('inst.voidCharge')}
                      onPress={() =>
                        Alert.alert(t('inst.voidCharge'), t('inst.voidChargeConfirm'), [
                          { text: t('common.cancel'), style: 'cancel' },
                          {
                            text: t('inst.voidCharge'),
                            style: 'destructive',
                            onPress: () =>
                              run(() => voidDebtCharge(deps, active, debt, c.id, deps.ids.newId())),
                          },
                        ])
                      }
                    />
                  </View>
                )}
              </View>
            );
          })}
        </Card>
      )}

      {detail.pastWriteOffs.length > 0 && (
        <Card>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('inst.writeOffHistory')}
          </Text>
          {detail.pastWriteOffs.map((w) => (
            <Text
              key={w.recordedAt}
              style={[styles.caption, { color: colors.textMuted }]}
              testID="write-off-history"
            >
              {date(w.occurredLocalDate)} · {money(w.amountMinor)}
              {w.reason ? ` · ${w.reason}` : ''} ·{' '}
              {t('inst.reopened', {
                date: date(localDateOf(w.reopenedAt, active.profile.timeZone)),
              })}
            </Text>
          ))}
        </Card>
      )}

      {dialog && (
        <Card>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {dialog.kind === 'correct' ? t('inst.correct') : t('inst.rebate')}
          </Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {dialog.kind === 'correct' ? t('inst.correctHint') : t('inst.rebateHint')}
          </Text>
          <CurrencyAmountInput
            compact
            currency={debt.currency}
            label={dialog.kind === 'correct' ? t('inst.newPrice') : t('inst.chargeAmount')}
            {...(dialog.kind === 'rebate'
              ? { hint: t('inst.rebateLeft', { amount: money(dialog.leftMinor) }) }
              : {})}
            value={amount}
            onChange={setAmount}
            keyboardType="decimal-pad"
            testID="inst-dialog-amount"
          />
          {problem !== null && (
            <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              label={t('common.save')}
              disabled={busy}
              testID="inst-dialog-save"
              onPress={() => {
                const minor = parseDebtAmount(debt, amount);
                if (minor === null) {
                  setProblem('amount');
                  return;
                }
                if (dialog.kind === 'correct' && detail.purchase) {
                  const purchase = detail.purchase;
                  run(() => correctPurchasePrice(deps, active, purchase, minor, deps.ids.newId()));
                } else if (dialog.kind === 'rebate') {
                  const chargeId = dialog.chargeId;
                  run(() =>
                    rebateDebtCharge(
                      deps,
                      active,
                      debt,
                      chargeId,
                      minor,
                      { occurredAt: new Date().toISOString() },
                      deps.ids.newId(),
                    ),
                  );
                }
              }}
            />
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setDialog(null)} />
          </View>
        </Card>
      )}
    </>
  );
}

/** The debt form's overdue reminder switch (D7, Q3), shown once the debt has a schedule. */
export function OverdueReminderSwitch({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  return (
    <View style={styles.switchRow}>
      <Text style={{ color: colors.text, flex: 1 }}>{t('debt.overdueReminder')}</Text>
      <Switch
        accessibilityLabel={t('debt.overdueReminder')}
        value={value}
        onValueChange={onChange}
        testID="debt-overdue-reminder"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { marginTop: SPACE.sm, gap: 2 },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  title: { fontSize: TYPE.label.size, fontWeight: '600' },
  group: { marginTop: SPACE.md, gap: SPACE.sm },
  actions: { marginTop: SPACE.lg, gap: SPACE.sm },
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    gap: 2,
  },
  inline: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginTop: SPACE.md },
});
