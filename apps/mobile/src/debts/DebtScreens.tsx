import { Fact } from '../components/Fact.tsx';
import {
  DebtError,
  debtDetail,
  debtEditor,
  debtIssueOf,
  debtsView,
  filterDebts,
  paymentEditor,
  paymentPreview,
  recordPayment,
  reopenDebt,
  saveDebt,
  voidDebt,
  voidPayment,
  writeOffDebt,
  type DebtDetail,
  type DebtEditor,
  type DebtForm,
  type DebtIssue,
  type DebtListFilter,
  type DebtSummary,
  type PaymentEditor,
  type PaymentForm,
} from '@expense-planner/application';
import { ReminderField } from '../reminders/ReminderField.tsx';
import {
  InstallmentActions,
  InstallmentSections,
  OverdueReminderSwitch,
} from './InstallmentScreens.tsx';
import { DebtAdjustments } from './DebtAdjustments.tsx';
import type { DebtDirection, Money } from '@expense-planner/contracts';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatDateTime,
  formatLocalDate,
  reminderChoiceLabel,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { CategoryIcon, CurrencyAmountInput, EmptyState } from '../components/premium.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { DateTimeField } from '../components/DateTimeField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import {
  debtEditRoute,
  debtMessageOf,
  debtRoute,
  installmentsRoute,
  paymentRoute,
  personRoute,
} from './parts.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';

const DIRECTIONS: readonly DebtDirection[] = ['receivable', 'payable'];

/** S15 debts (EP-016): what is owed each way, per currency, and the list of debts. */
export function DebtsScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  // EP-057: S21's "Closed debts" opens the list on Closed; a choice made here wins.
  const shown = useLocalSearchParams<{ show?: string }>().show;
  const [chosen, setFilter] = useState<DebtListFilter | null>(null);
  const filter = chosen ?? (shown === 'closed' ? 'closed' : 'open');
  const [direction, setDirection] = useState<DebtDirection | 'all'>('all');
  const view = useQuery({
    queryKey: ['debts', 'list'],
    queryFn: () => debtsView(active, new Date().toISOString()),
  });
  return (
    <Screen title={t('screen.S15')} testID="screen-S15">
      <Text style={{ color: colors.textMuted }}>{t('debt.hint')}</Text>
      {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
      {view.data?.any !== false && (
        <View style={styles.actions}>
          <Button
            label={t('debt.add')}
            onPress={() => router.push(debtEditRoute())}
            testID="debt-add"
          />
        </View>
      )}
      {/* EP-038 (D8): the dedicated installment purchase workflow. */}
      <Button
        kind="secondary"
        label={t('inst.buy')}
        onPress={() => router.push(installmentsRoute())}
        testID="debt-buy-installments"
      />
      {/* EP-057 (D1): the Debt & Installment dashboard, once a debt exists. */}
      {view.data?.any && (
        <Button
          kind="secondary"
          label={t('debtDash.homeLink')}
          onPress={() => router.push('/more/debt-overview')}
          testID="debts-overview-link"
        />
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : !view.data.any ? (
        <View testID="debts-empty">
          <EmptyState
            icon="money"
            title={t('debt.empty')}
            action={
              <Button
                label={t('debt.add')}
                onPress={() => router.push(debtEditRoute())}
                testID="debt-add"
              />
            }
          />
        </View>
      ) : (
        <>
          {view.data.totals.length > 0 && (
            <Card title={t('debt.totals')}>
              {view.data.totals.map((total) => (
                <Fact
                  style={styles.fact}
                  key={`${total.currency}-${total.direction}`}
                  label={t(total.direction === 'receivable' ? 'debt.owedToMe' : 'debt.iOwe')}
                >
                  <AmountText
                    money={{ currency: total.currency, amountMinor: total.outstandingMinor }}
                  />
                </Fact>
              ))}
            </Card>
          )}
          <ChoiceList
            label={t('debt.filter')}
            choices={[
              { value: 'open', label: t('debt.filter.open') },
              { value: 'closed', label: t('debt.filter.closed') },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as DebtListFilter)}
            testID="debt-filter"
          />
          <ChoiceList
            label={t('debt.direction')}
            choices={[
              { value: 'all', label: t('debt.direction.all') },
              ...DIRECTIONS.map((d) => ({ value: d, label: t(`debt.direction.${d}`) })),
            ]}
            value={direction}
            onChange={(v) => setDirection(v as DebtDirection | 'all')}
            testID="debt-direction-filter"
          />
          <DebtList
            debts={filterDebts(view.data.debts, filter, direction === 'all' ? null : direction)}
          />
        </>
      )}
    </Screen>
  );
}

export function DebtList({ debts }: { debts: readonly DebtSummary[] }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  if (debts.length === 0) {
    return (
      <Text style={[styles.empty, { color: colors.text }]} testID="debts-none">
        {t('debt.noResults')}
      </Text>
    );
  }
  return (
    <View>
      {debts.map((s) => (
        <RecordRow
          key={s.debt.id}
          icon={<CategoryIcon icon={s.debt.direction === 'receivable' ? 'income' : 'expense'} />}
          title={s.counterparty}
          amount={
            <AmountText
              size="body"
              money={{ currency: s.debt.currency, amountMinor: s.outstandingMinor }}
            />
          }
          meta={[
            [
              t(`debt.direction.${s.debt.direction}`),
              t(`debt.status.${s.status}`),
              s.debt.dueDate
                ? t('debt.due', { date: formatLocalDate(s.debt.dueDate, language, dates) })
                : null,
            ]
              .filter(Boolean)
              .join(' · '),
          ]}
          onPress={() => router.push(debtRoute(s.debt.id))}
          testID={`debt-row-${s.counterparty}`}
        />
      ))}
    </View>
  );
}

/** S15 detail, above the tabs. */
export function DebtDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['debts', 'detail', id],
    queryFn: async () => {
      const found = await debtDetail(active, id, new Date().toISOString());
      if (!found) throw new DebtError('notFound', `debt ${id} not found`);
      return found;
    },
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError) {
    return (
      <Screen title={t('screen.S15')} testID="screen-S15-detail">
        <ScreenError message={t('debt.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <DebtDetailView detail={detail.data} />;
}

function DebtDetailView({ detail }: { detail: DebtDetail }) {
  const [writingOff, setWritingOff] = useState(false);
  const [reason, setReason] = useState('');
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { summary } = detail;
  const { debt } = summary;
  const money = (amountMinor: number): Money => ({ currency: debt.currency, amountMinor });
  const text = (amountMinor: number) => formatAmount(money(amountMinor), language).text;
  const run = (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    work()
      .then(() => after?.())
      .catch((error: unknown) => setProblem(debtIssueOf(error)))
      .finally(() => setBusy(false));
  };
  const confirm = (message: string, action: string, work: () => void) =>
    Alert.alert(message, undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: action, style: 'destructive', onPress: work },
    ]);

  return (
    <Screen title={summary.counterparty} testID="screen-S15-detail">
      <NewerVersionNotice id={debt.id} />
      <Card>
        <View testID="debt-outstanding">
          <AmountText money={money(summary.outstandingMinor)} />
        </View>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {[
            t('debt.outstanding'),
            t(`debt.direction.${debt.direction}`),
            t(`debt.status.${summary.status}`),
          ].join(' · ')}
        </Text>
        <Fact style={styles.fact} label={t('debt.principal')}>
          <AmountText money={money(debt.principalMinor)} />
        </Fact>
        <Fact style={styles.fact} label={t('debt.paid')}>
          <AmountText money={money(summary.settledMinor)} />
        </Fact>
        {debt.writeOff && (
          <Fact style={styles.fact} label={t('debt.writtenOff')}>
            <AmountText money={money(debt.writeOff.amountMinor)} />
          </Fact>
        )}
        {detail.person && (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push(personRoute(detail.person!.id))}
          >
            <Fact style={styles.fact} label={t('debt.person')}>
              <Text style={{ color: colors.link }}>{detail.person.name}</Text>
            </Fact>
          </Pressable>
        )}
        <Fact style={styles.fact} label={t('debt.date')}>
          {formatLocalDate(debt.occurredLocalDate, language, dates)}
        </Fact>
        {debt.dueDate && (
          <Fact style={styles.fact} label={t('debt.dueDate')}>
            {formatLocalDate(debt.dueDate, language, dates)}
          </Fact>
        )}
        {debt.dueDate && debt.reminderDaysBefore != null && (
          <Fact style={styles.fact} label={t('reminder.label')}>
            {reminderChoiceLabel(debt.reminderDaysBefore, language)}
          </Fact>
        )}
        {debt.note && (
          <Fact style={styles.fact} label={t('debt.note')}>
            {debt.note}
          </Fact>
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {detail.openingWalletName === null
            ? t('debt.noCash')
            : t('debt.openedWith', { wallet: detail.openingWalletName })}
        </Text>
      </Card>
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
      )}
      {debt.status === 'posted' && (
        <View style={styles.actions}>
          {detail.canPay && (
            <Button
              label={t('debt.pay')}
              onPress={() => router.push(paymentRoute(debt.id))}
              testID="debt-pay"
            />
          )}
          <Button
            kind="secondary"
            label={t('debt.edit')}
            onPress={() => router.push(debtEditRoute({ id: debt.id }))}
            testID="debt-edit"
          />
          {detail.canWriteOff && (
            <Button
              kind="secondary"
              label={t('debt.writeOff')}
              disabled={busy}
              testID="debt-write-off"
              onPress={() => setWritingOff(true)}
            />
          )}
          {detail.canReopen && (
            <Button
              kind="secondary"
              label={t('debt.reopen')}
              disabled={busy}
              testID="debt-reopen"
              onPress={() => run(() => reopenDebt(deps, active, debt, deps.ids.newId()))}
            />
          )}
          {detail.canVoid && (
            <Button
              kind="secondary"
              label={t('debt.void')}
              disabled={busy}
              testID="debt-void"
              onPress={() =>
                confirm(t('debt.voidConfirm'), t('debt.void'), () =>
                  run(
                    () => voidDebt(deps, active, debt, deps.ids.newId()),
                    () => router.back(),
                  ),
                )
              }
            />
          )}
        </View>
      )}
      {debt.status === 'posted' && (
        // EP-038: installment actions in their own row, so the row above keeps its layout.
        <View style={styles.actions}>
          <InstallmentActions detail={detail} />
        </View>
      )}
      {writingOff && (
        <Card>
          <Text style={{ color: colors.text }}>
            {t('debt.writeOffConfirm', { amount: text(summary.outstandingMinor) })}
          </Text>
          {/* EP-038 (Q4): an optional reason, kept with the write-off. */}
          <Field
            label={t('inst.reason')}
            value={reason}
            onChangeText={setReason}
            maxLength={200}
            testID="write-off-reason"
          />
          <View style={styles.actions}>
            <Button
              label={t('debt.writeOff')}
              disabled={busy}
              testID="write-off-confirm"
              onPress={() => {
                setWritingOff(false);
                run(() => writeOffDebt(deps, active, debt, deps.ids.newId(), reason));
              }}
            />
            <Button
              kind="secondary"
              label={t('common.cancel')}
              onPress={() => setWritingOff(false)}
            />
          </View>
        </Card>
      )}
      <InstallmentSections detail={detail} />
      <DebtAdjustments detail={detail} />
      <Card title={t('debt.payments')}>
        {detail.settlements.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('debt.noPayments')}</Text>
        ) : (
          detail.settlements.map(({ settlement, walletName, outstandingAfterMinor }) => {
            const voided = settlement.status === 'void';
            return (
              <View
                key={settlement.id}
                style={[styles.row, { borderColor: colors.border }]}
                testID="payment-row"
              >
                <View style={styles.inline}>
                  <Text style={[styles.title, { color: colors.text }]}>{walletName}</Text>
                  <AmountText money={money(settlement.principalMinor)} />
                </View>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {[
                    formatDateTime(settlement.occurredAt, settlement.occurredTz, language, dates),
                    settlement.interestMinor === null
                      ? null
                      : t('debt.payment.interest', { amount: text(settlement.interestMinor) }),
                    outstandingAfterMinor === null
                      ? null
                      : t('debt.payment.after', { amount: text(outstandingAfterMinor) }),
                    voided ? t('debt.payment.voided') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {!voided && debt.status === 'posted' && debt.writeOff === null && (
                  <View style={styles.actions}>
                    <Button
                      kind="secondary"
                      label={t('debt.payment.void')}
                      disabled={busy}
                      testID="payment-void"
                      onPress={() =>
                        confirm(t('debt.payment.voidConfirm'), t('debt.payment.void'), () =>
                          run(() => voidPayment(deps, active, settlement, deps.ids.newId())),
                        )
                      }
                    />
                  </View>
                )}
              </View>
            );
          })
        )}
      </Card>
    </Screen>
  );
}

/** S15 debt form, above the tabs: no id creates (optionally for a person), an id edits. */
export function DebtEditorScreen({
  id,
  personId,
  direction,
}: {
  id: string | null;
  personId: string | null;
  direction: string | null;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'editor', id ?? 'new', personId, direction, instance],
    queryFn: async () => {
      const found = await debtEditor(
        deps,
        active,
        id
          ? { action: 'edit', id }
          : {
              action: 'create',
              ...(personId ? { personId } : {}),
              ...(direction === 'receivable' || direction === 'payable' ? { direction } : {}),
            },
      );
      if (!found) throw new DebtError('notFound', `debt ${id ?? ''} not found`);
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('debt.edit')} testID="screen-S15-edit">
        <ScreenError message={t('debt.error.notFound')} onRetry={() => void editor.refetch()} />
      </Screen>
    );
  }
  return <DebtEditorForm editor={editor.data} />;
}

function DebtEditorForm({ editor: loaded }: { editor: DebtEditor }) {
  // EP-109: a new debt keeps the ids the form opened with.
  const editor = usePinned(loaded, ['debtId', 'movementId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<DebtForm>(editor.initial);
  const [typed, setTyped] = useState(editor.initial.personId === '');
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<DebtForm>) => setForm((f) => ({ ...f, ...changes }));
  const editing = editor.editing !== null;
  const err = (...issues: DebtIssue[]) =>
    problem !== null && issues.includes(problem) ? t(debtMessageOf(problem)) : null;
  const wallets = editor.wallets.filter((w) => w.currency === form.currency);

  return (
    <Screen title={editing ? t('debt.edit') : t('debt.add')} testID="screen-S15-edit" avoidKeyboard>
      {!editing && (
        <ChoiceList
          label={t('debt.direction')}
          choices={DIRECTIONS.map((d) => ({
            value: d,
            label: t(`debt.direction.${d}`),
            detail: t(`debt.direction.${d}.hint`),
          }))}
          value={form.direction}
          onChange={(v) => set({ direction: v as DebtDirection })}
          testID="debt-direction"
        />
      )}
      {!typed && editor.people.length > 0 ? (
        <>
          <ChoiceList
            label={t('debt.person')}
            choices={editor.people.map((p) => ({ value: p.id, label: p.name }))}
            value={form.personId}
            onChange={(personId) => set({ personId })}
            error={err('counterparty')}
            testID="debt-person"
          />
          <Button
            kind="secondary"
            label={t('debt.person.typed')}
            onPress={() => setTyped(true)}
            testID="debt-type-name"
          />
        </>
      ) : (
        <Field
          label={t('debt.counterpartyName')}
          value={form.counterpartyName}
          onChangeText={(counterpartyName) => set({ counterpartyName })}
          maxLength={80}
          error={err('counterparty')}
          testID="debt-name"
        />
      )}
      <CurrencyAmountInput
        compact
        currency={form.currency}
        label={t('debt.amount')}
        value={form.amount}
        onChange={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        error={err('amount', 'belowSettled')}
        testID="debt-amount"
      />
      {!editing && editor.currencies.length > 1 && (
        <ChoiceList
          label={t('debt.currency')}
          choices={editor.currencies.map((c) => ({ value: c, label: c }))}
          value={form.currency}
          onChange={(c) => set({ currency: c as DebtForm['currency'], walletId: '' })}
          testID="debt-currency"
        />
      )}
      <ChoiceList
        label={t('debt.wallet')}
        choices={[
          { value: '', label: t('debt.wallet.none') },
          ...wallets.map((w) => ({ value: w.id, label: w.name })),
        ]}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        error={err('wallet', 'currency')}
        testID="debt-wallet"
      />
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {t(`debt.wallet.hint.${form.direction}`)}
      </Text>
      <DateTimeField
        hijri
        label={t('debt.date')}
        value={form.localDateTime}
        onChange={(localDateTime) => set({ localDateTime })}
        display={form.localDateTime.replace('T', ' ')}
        error={err('date')}
      />
      {editor.hasSchedule && (
        <>
          <ReminderField
            value={form.reminderDaysBefore}
            onChange={(reminderDaysBefore) => set({ reminderDaysBefore })}
            testID="debt-reminder-schedule"
          />
          <OverdueReminderSwitch
            value={form.overdueReminder === true}
            onChange={(overdueReminder) => set({ overdueReminder })}
          />
        </>
      )}
      {form.dueDate === '' ? (
        <Button
          kind="secondary"
          label={t('debt.dueDate.add')}
          onPress={() => set({ dueDate: form.localDateTime.slice(0, 10) })}
          testID="debt-due-add"
        />
      ) : (
        <>
          <DateField
            hijri
            label={t('debt.dueDate')}
            value={form.dueDate}
            onChange={(dueDate) => set({ dueDate })}
            testID="debt-due"
          />
          <Button
            kind="secondary"
            label={t('debt.dueDate.clear')}
            onPress={() => set({ dueDate: '' })}
            testID="debt-due-clear"
          />
          {!editor.hasSchedule && (
            <ReminderField
              value={form.reminderDaysBefore}
              onChange={(reminderDaysBefore) => set({ reminderDaysBefore })}
              testID="debt-reminder"
            />
          )}
        </>
      )}
      <Field
        label={t('debt.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        error={err('note')}
        testID="debt-note"
      />
      {problem !== null &&
        !['counterparty', 'amount', 'belowSettled', 'wallet', 'currency', 'date', 'note'].includes(
          problem,
        ) && <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>}
      <View style={styles.actions}>
        <Button
          label={t('debt.save')}
          disabled={busy}
          testID="debt-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveDebt(deps, active, editor, typed ? { ...form, personId: '' } : form, key)
              .then((debt) => {
                toast.saved();
                router.replace(debtRoute(debt.id));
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

/** S15 payment, above the tabs: states its effect before it is posted. */
export function PaymentScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'payment', id, instance],
    queryFn: async () => {
      const found = await paymentEditor(deps, active, id);
      if (!found) throw new DebtError('nothingOwed', `debt ${id} takes no payment`);
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('payment.title')} testID="screen-S15-pay">
        <ScreenError message={t('debt.error.nothingOwed')} onRetry={() => void editor.refetch()} />
      </Screen>
    );
  }
  return <PaymentFormView editor={editor.data} />;
}

function PaymentFormView({ editor: loaded }: { editor: PaymentEditor }) {
  const editor = usePinned(loaded, [
    'settlementId',
    'movementId',
    'interestTransactionId',
    'excessDebtId',
    'excessMovementId',
  ]);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<PaymentForm>(editor.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const set = (changes: Partial<PaymentForm>) => setForm((f) => ({ ...f, ...changes }));
  const { debt } = editor;
  const text = (amountMinor: number) =>
    formatAmount({ currency: debt.currency, amountMinor }, language).text;
  const preview = paymentPreview(editor, form);
  const ready = preview.amountMinor !== null && preview.walletName !== '';
  const err = (...issues: DebtIssue[]) =>
    problem !== null && issues.includes(problem) ? t(debtMessageOf(problem)) : null;

  return (
    <Screen title={t('payment.title')} testID="screen-S15-pay" avoidKeyboard>
      <Text style={{ color: colors.textMuted }} testID="payment-owed">
        {editor.counterparty} · {t('payment.owed', { amount: text(editor.outstandingMinor) })}
      </Text>
      <ChoiceList
        label={t('payment.wallet')}
        choices={editor.wallets.map((w) => ({ value: w.id, label: w.name }))}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        error={err('wallet', 'currency')}
        testID="payment-wallet"
      />
      <CurrencyAmountInput
        compact
        currency={debt.currency}
        label={t('payment.amount')}
        value={form.amount}
        onChange={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        error={err('amount', 'overpayment')}
        testID="payment-amount"
      />
      {preview.excessMinor > 0 && (
        <Card>
          <Text style={{ color: colors.text }}>
            {t('payment.excess', { amount: text(preview.excessMinor) })}
          </Text>
          <View style={styles.switchRow}>
            <Text style={{ color: colors.text, flex: 1 }}>
              {t(`payment.excess.${debt.direction}`, {
                amount: text(preview.excessMinor),
                name: editor.counterparty,
              })}
            </Text>
            <Switch
              accessibilityLabel={t(`payment.excess.${debt.direction}`, {
                amount: text(preview.excessMinor),
                name: editor.counterparty,
              })}
              value={form.excessAsNewDebt}
              onValueChange={(excessAsNewDebt) => set({ excessAsNewDebt })}
              testID="payment-excess"
            />
          </View>
        </Card>
      )}
      {/* ADR-048 (A1): the part paying charges on money lent, prefilled; income when paid. */}
      {editor.unpaidChargesMinor > 0 && (
        <>
          <CurrencyAmountInput
            compact
            currency={debt.currency}
            label={t('payment.charges')}
            hint={t('payment.chargesHint', { amount: text(editor.unpaidChargesMinor) })}
            value={form.charge}
            onChange={(charge) => set({ charge })}
            keyboardType="decimal-pad"
            error={err('charge', 'chargeOverpayment', 'lentChargesUnpaid')}
            testID="payment-charges"
          />
          {form.charge.trim() !== '' && (
            <ChoiceList
              label={t('payment.chargeCategory')}
              choices={editor.interestCategories.map((o) => ({
                value: o.category.id,
                label: o.fullName,
              }))}
              value={form.chargeCategoryId}
              onChange={(chargeCategoryId) => set({ chargeCategoryId })}
              error={err('chargeCategory')}
              testID="payment-charge-category"
            />
          )}
        </>
      )}
      <CurrencyAmountInput
        compact
        currency={debt.currency}
        label={t('payment.interest')}
        hint={t(`payment.interestHint.${debt.direction}`)}
        value={form.interest}
        onChange={(interest) => set({ interest })}
        keyboardType="decimal-pad"
        error={err('interest')}
        testID="payment-interest"
      />
      {form.interest.trim() !== '' && (
        <ChoiceList
          label={t('payment.interestCategory')}
          choices={editor.interestCategories.map((o) => ({
            value: o.category.id,
            label: o.fullName,
          }))}
          value={form.interestCategoryId}
          onChange={(interestCategoryId) => set({ interestCategoryId })}
          error={err('interestCategory')}
          testID="payment-interest-category"
        />
      )}
      <DateTimeField
        hijri
        label={t('payment.date')}
        value={form.localDateTime}
        onChange={(localDateTime) => set({ localDateTime })}
        display={form.localDateTime.replace('T', ' ')}
        error={err('date')}
      />
      <Field
        label={t('payment.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        testID="payment-note"
      />
      {ready && (
        <Card>
          <Text style={{ color: colors.text }} testID="payment-preview">
            {t(`payment.preview.${debt.direction}`, {
              amount: text(preview.amountMinor ?? 0),
              name: editor.counterparty,
              wallet: preview.walletName,
              remaining: text(preview.remainingMinor),
            })}
          </Text>
          {preview.interestMinor > 0 && (
            <Text style={{ color: colors.text }}>
              {t(`payment.preview.interest.${debt.direction}`, {
                amount: text(preview.interestMinor),
              })}
            </Text>
          )}
          {preview.chargeMinor > 0 && (
            <Text style={{ color: colors.text }} testID="payment-preview-charges">
              {t('payment.preview.charges', { amount: text(preview.chargeMinor) })}
            </Text>
          )}
        </Card>
      )}
      {problem !== null &&
        ![
          'wallet',
          'currency',
          'amount',
          'overpayment',
          'interest',
          'interestCategory',
          'date',
          'charge',
          'chargeOverpayment',
          'lentChargesUnpaid',
          'chargeCategory',
        ].includes(problem) && (
          <AlertText style={{ color: colors.expense }}>{t(debtMessageOf(problem))}</AlertText>
        )}
      <View style={styles.actions}>
        <Button
          label={t('payment.save')}
          disabled={busy}
          testID="payment-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            recordPayment(deps, active, editor, form, key)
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

const styles = StyleSheet.create({
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: 2,
  },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  title: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  empty: { marginTop: SPACE.lg, fontSize: TYPE.body.size },
  fact: { marginTop: SPACE.sm, gap: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.sm, gap: SPACE.md },
});
