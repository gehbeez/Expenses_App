'use client';

// EP-038 PR C: installment screens on web (S15): buy in installments, a repayment schedule,
// early settlement and a charge, and the financing parts of the debt detail. The forms, previews
// and rules live in `@expense-planner/application`; these screens only show them.
import { localDateOf } from '@expense-planner/domain';
import {
  CHARGE_KINDS,
  DebtError,
  INSTALLMENT_FREQUENCIES,
  ScheduleError,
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
  type ChargeEditor,
  type DebtDetail,
  type DebtIssue,
  type EarlySettlementForm,
  type EarlySettlementScreen as Settlement,
  type InstallmentFrequency,
  type InstallmentPurchaseEditor,
  type InstallmentPurchaseForm,
  type ScheduleEditor,
  type ScheduleIssue,
  ASSET_KINDS,
} from '@expense-planner/application';
import type { AssetKind, CurrencyCode } from '@expense-planner/contracts';
import {
  formatAmount,
  formatLocalDate,
  type ActionBinding,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { DebtNotFound } from './DebtNotFound.tsx';
import { assetHref } from '../assets/parts.ts';
import { screenHref, useScreenParams } from '../navigation/screenParams.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useDates } from '../language/useDates.ts';
import { ReminderField } from '../reminders/ReminderField.tsx';
import { detailHref } from '../transactions/parts.ts';
import { chargeHref, debtHref, debtMessageOf, scheduleHref, settleHref } from './parts.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

const scheduleMessageOf = (issue: ScheduleIssue): MessageKey =>
  `schedule.error.${issue}` as MessageKey;

function useMoney(currency: CurrencyCode | null) {
  const { language } = useLanguage();
  return (amountMinor: number) =>
    currency === null ? '' : formatAmount({ currency, amountMinor }, language).text;
}

function Line({ label, value, testId }: { label: string; value: ReactNode; testId?: string }) {
  return (
    <div className="fact" data-testid={testId}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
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
  if (!failed) return <p role="status">{t('common.loading')}</p>;
  return (
    <section className="screen" data-screen-id="S15">
      <h1 className="screen-title">{title}</h1>
      <ScreenError message={t('debt.error.notFound')} onRetry={onRetry} />
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Buy in installments
// ---------------------------------------------------------------------------------------------

export function InstallmentPurchaseScreen() {
  const params = useScreenParams('debtInstallments');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const prefill = {
    amount: params.amount,
    categoryId: params.category,
    walletId: params.wallet,
    description: params.note,
    localDateTime: params.at,
  };
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'installments', screenHref('debtInstallments', params), instance],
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
  return <InstallmentPurchaseForm editor={editor.data} />;
}

function InstallmentPurchaseForm({ editor: loaded }: { editor: InstallmentPurchaseEditor }) {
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
  const router = useRouter();
  const [form, setForm] = useState<InstallmentPurchaseForm>(editor.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  // Bound to the new debt's id, made when this form opened with what S04 handed over.
  const { save, cancelled } = useBoundSave(editor.debtId, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<InstallmentPurchaseForm>) => setForm((f) => ({ ...f, ...changes }));
  const preview = installmentPurchasePreview(editor, form);
  const money = useMoney(preview.currency);
  const fieldError = (...issues: DebtIssue[]) =>
    problem !== null && issues.includes(problem) ? (
      <p className="field-error" role="alert">
        {t(debtMessageOf(problem))}
      </p>
    ) : null;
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

  return (
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('inst.title')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => saveInstallmentPurchase(deps, active, editor, form, key),
            (debt) => {
              toast.saved();
              router.replace(debtHref(debt.id));
            },
            (err) => setProblem(debtIssueOf(err)),
          );
        }}
      >
        <label className="check">
          <input
            type="checkbox"
            checked={form.asAsset}
            onChange={(e) => set({ asAsset: e.target.checked })}
          />{' '}
          {t('inst.asAsset')}
        </label>
        {form.asAsset && <p className="hint">{t('inst.asAssetHint')}</p>}
        <div className="field">
          <label className="label" htmlFor="inst-what">
            {t(form.asAsset ? 'inst.assetName' : 'inst.whatBought')}
          </label>
          <input
            id="inst-what"
            className="input"
            value={form.description}
            aria-invalid={problem === 'note' || problem === 'assetName' || undefined}
            onChange={(e) => set({ description: e.target.value })}
          />
          {fieldError('note', 'assetName')}
        </div>
        {form.asAsset && (
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="inst-asset-kind">
                {t('asset.kind')}
              </label>
              <select
                id="inst-asset-kind"
                className="input"
                value={form.assetKind}
                onChange={(e) => set({ assetKind: e.target.value as AssetKind })}
              >
                {ASSET_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`asset.kind.${kind}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="inst-ownership">
                {t('asset.ownership.yours')}
              </label>
              <input
                id="inst-ownership"
                className="input"
                dir="ltr"
                inputMode="decimal"
                value={form.ownership}
                aria-invalid={problem === 'ownership' || undefined}
                onChange={(e) => set({ ownership: e.target.value })}
              />
              {fieldError('ownership')}
            </div>
          </div>
        )}
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="inst-price">
              {t('inst.price')}
            </label>
            <input
              id="inst-price"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.amount}
              aria-invalid={problem === 'amount' || undefined}
              onChange={(e) => set({ amount: e.target.value })}
            />
            {fieldError('amount')}
          </div>
          {!form.asAsset && (
            <div className="field">
              <label className="label" htmlFor="inst-category">
                {t('inst.category')}
              </label>
              <select
                id="inst-category"
                className="input"
                value={form.categoryId}
                aria-invalid={problem === 'category' || undefined}
                onChange={(e) => set({ categoryId: e.target.value })}
              >
                <option value="">—</option>
                {editor.expenseCategories.map((o) => (
                  <option key={o.category.id} value={o.category.id}>
                    {o.fullName}
                  </option>
                ))}
              </select>
              {fieldError('category')}
            </div>
          )}
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="inst-wallet">
              {t('inst.wallet')}
            </label>
            <select
              id="inst-wallet"
              className="input"
              value={form.walletId}
              aria-invalid={problem === 'wallet' || undefined}
              aria-describedby="inst-wallet-hint"
              onChange={(e) => set({ walletId: e.target.value })}
            >
              <option value="">—</option>
              {editor.wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} {w.currency}
                </option>
              ))}
            </select>
            <p className="hint" id="inst-wallet-hint">
              {t('inst.walletHint')}
            </p>
            {fieldError('wallet')}
          </div>
          <div className="field">
            <label className="label" htmlFor="inst-date">
              {t('inst.date')}
            </label>
            <input
              id="inst-date"
              className="input"
              type="datetime-local"
              value={form.localDateTime}
              aria-invalid={problem === 'date' || undefined}
              onChange={(e) => set({ localDateTime: e.target.value })}
            />
            <HijriHint value={form.localDateTime} />
            {fieldError('date')}
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="inst-provider">
              {t('inst.provider')}
            </label>
            <select
              id="inst-provider-person"
              className="input"
              aria-label={t('debt.person')}
              value={form.personId}
              onChange={(e) => set({ personId: e.target.value })}
            >
              <option value="">—</option>
              {editor.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {form.personId === '' && (
              <input
                id="inst-provider"
                className="input"
                value={form.counterpartyName}
                aria-invalid={problem === 'counterparty' || undefined}
                aria-describedby="inst-provider-hint"
                onChange={(e) => set({ counterpartyName: e.target.value })}
              />
            )}
            <p className="hint" id="inst-provider-hint">
              {t('inst.providerHint')}
            </p>
            {fieldError('counterparty')}
          </div>
          <div className="field">
            <label className="label" htmlFor="inst-down">
              {t('inst.downPayment')}
            </label>
            <input
              id="inst-down"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.downPayment}
              aria-invalid={
                problem === 'downPayment' || problem === 'downPaymentTooLarge' || undefined
              }
              onChange={(e) => set({ downPayment: e.target.value })}
            />
            {fieldError('downPayment', 'downPaymentTooLarge')}
          </div>
        </div>

        <fieldset className="card">
          <legend className="card-title">{t('inst.charges')}</legend>
          {form.charges.map((c, n) => {
            const update = (changes: Partial<(typeof form.charges)[number]>) =>
              set({ charges: form.charges.map((x, i) => (i === n ? { ...x, ...changes } : x)) });
            return (
              <div className="field-row" key={n} data-testid="inst-charge">
                <div className="field">
                  <label className="label" htmlFor={`inst-charge-kind-${String(n)}`}>
                    {t('inst.chargeKind')}
                  </label>
                  <select
                    id={`inst-charge-kind-${String(n)}`}
                    className="input"
                    value={c.kind}
                    onChange={(e) => update({ kind: e.target.value as typeof c.kind })}
                  >
                    {CHARGE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`inst.chargeKind.${k}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor={`inst-charge-amount-${String(n)}`}>
                    {t('inst.chargeAmount')}
                  </label>
                  <input
                    id={`inst-charge-amount-${String(n)}`}
                    className="input"
                    dir="ltr"
                    inputMode="decimal"
                    value={c.amount}
                    aria-invalid={problem === 'charge' || undefined}
                    onChange={(e) => update({ amount: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor={`inst-charge-how-${String(n)}`}>
                    {t('inst.chargeHow')}
                  </label>
                  <select
                    id={`inst-charge-how-${String(n)}`}
                    className="input"
                    value={c.addedToDebt ? 'added' : 'now'}
                    onChange={(e) => update({ addedToDebt: e.target.value === 'added' })}
                  >
                    <option value="added">{t('inst.chargeAdded')}</option>
                    <option value="now">{t('inst.chargePaidNow')}</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => set({ charges: form.charges.filter((_, i) => i !== n) })}
                >
                  {t('inst.removeCharge')}
                </button>
              </div>
            );
          })}
          {fieldError('charge')}
          {form.charges.length < 10 && (
            <button
              type="button"
              className="button-secondary"
              onClick={() =>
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
            >
              {t('inst.addCharge')}
            </button>
          )}
        </fieldset>

        <fieldset className="card">
          <legend className="card-title">{t('inst.schedule')}</legend>
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="inst-count">
                {t('inst.count')}
              </label>
              <input
                id="inst-count"
                className="input"
                dir="ltr"
                inputMode="numeric"
                value={form.count}
                aria-invalid={problem === 'schedule' || undefined}
                onChange={(e) => set({ count: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="inst-frequency">
                {t('inst.frequency')}
              </label>
              <select
                id="inst-frequency"
                className="input"
                value={form.frequency}
                onChange={(e) => set({ frequency: e.target.value as InstallmentFrequency })}
              >
                {INSTALLMENT_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {t(`inst.frequency.${f}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="inst-first">
                {t('inst.firstDue')}
              </label>
              <input
                id="inst-first"
                className="input"
                type="date"
                value={form.firstDueDate}
                aria-invalid={problem === 'dueDate' || undefined}
                onChange={(e) => set({ firstDueDate: e.target.value })}
              />
              {fieldError('dueDate')}
            </div>
          </div>
          {fieldError('schedule')}
          <div className="field">
            <label className="label" htmlFor="inst-interest">
              {t('inst.interest')}
            </label>
            <input
              id="inst-interest"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.interestPerInstallment}
              aria-invalid={problem === 'interest' || undefined}
              aria-describedby="inst-interest-hint"
              onChange={(e) => set({ interestPerInstallment: e.target.value })}
            />
            <p className="hint" id="inst-interest-hint">
              {t('inst.interestHint')}
            </p>
            {fieldError('interest')}
          </div>
          <ReminderField
            id="inst-reminder"
            value={form.reminderDaysBefore}
            onChange={(reminderDaysBefore) => set({ reminderDaysBefore })}
          />
        </fieldset>

        {preview.currency !== null && preview.priceMinor !== null && (
          <div className="card" role="status" data-testid="inst-summary">
            <h2 className="card-title">{t('inst.summary')}</h2>
            <dl className="facts">
              <Line label={t('inst.summary.price')} value={money(preview.priceMinor)} />
              <Line label={t('inst.summary.down')} value={money(preview.downPaymentMinor)} />
              {preview.financedMinor !== null && (
                <Line label={t('inst.summary.financed')} value={money(preview.financedMinor)} />
              )}
              {preview.chargesAddedMinor > 0 && (
                <Line
                  label={t('inst.summary.chargesAdded')}
                  value={money(preview.chargesAddedMinor)}
                />
              )}
              {preview.chargesPaidMinor > 0 && (
                <Line
                  label={t('inst.summary.chargesPaid')}
                  value={money(preview.chargesPaidMinor)}
                />
              )}
              {preview.obligationMinor !== null && (
                <Line
                  label={t('inst.summary.obligation')}
                  value={money(preview.obligationMinor)}
                  testId="inst-obligation"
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
                  testId="inst-each"
                />
              )}
              {preview.expectedInterestMinor > 0 && (
                <Line
                  label={t('inst.summary.expectedInterest')}
                  value={money(preview.expectedInterestMinor)}
                />
              )}
              <Line label={t('inst.summary.paidToday')} value={money(preview.paidTodayMinor)} />
            </dl>
            <p className="hint">{t('inst.expenseNote')}</p>
          </div>
        )}

        {problem !== null && !handled.includes(problem) && (
          <p className="field-error" role="alert">
            {t(debtMessageOf(problem))}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            {t('inst.save')}
          </button>
        </div>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Repayment schedule: add one, or plan the rest again (D4, plan section 6)
// ---------------------------------------------------------------------------------------------

export function ScheduleScreen() {
  const id = useScreenParams('debtSchedule').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['debts', 'schedule', id],
    queryFn: async () => {
      const found = await scheduleEditor(deps, active, id ?? '');
      if (!found) throw new DebtError('nothingOwed', `debt ${id} takes no schedule`);
      return found;
    },
    enabled: id !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (id === undefined) return <DebtNotFound />;
  if (!editor.data) {
    return (
      <Loading
        title={t('inst.scheduleTitle')}
        failed={editor.isError}
        onRetry={() => void editor.refetch()}
      />
    );
  }
  return <ScheduleForm editor={editor.data} />;
}

function ScheduleForm({ editor }: { editor: ScheduleEditor }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const money = useMoney(editor.debt.currency);
  const [count, setCount] = useState('12');
  const [frequency, setFrequency] = useState<InstallmentFrequency>('monthly');
  const [first, setFirst] = useState('');
  const [interest, setInterest] = useState('');
  const [problem, setProblem] = useState<ScheduleIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(editor.debt.id, setBusy);
  const respread = respreadPreview(editor);
  const done = () => {
    toast.saved();
    router.replace(debtHref(editor.debt.id));
  };
  const fail = (err: unknown) =>
    setProblem(
      err instanceof ScheduleError
        ? err.issue
        : debtIssueOf(err) === 'conflict'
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
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('inst.scheduleTitle')}
      </h1>
      {cancelled && <ActionCancelled />}
      <p className="hint" data-testid="schedule-needed">
        {t('inst.scheduleNeeded', { amount: money(editor.neededMinor) })}
      </p>
      {respread && (
        <div className="card" data-testid="schedule-respread">
          <h2 className="card-title">{t('inst.lower')}</h2>
          <p className="hint">{t('inst.lowerHint')}</p>
          <p>
            {t('inst.lowerConfirm', {
              count: String(respread.length),
              amount: money(respread[0]!.expectedPrincipalMinor),
              date: formatLocalDate(respread.at(-1)!.dueDate, language, dates),
            })}
          </p>
          <div className="actions actions-start">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
                setProblem(null);
                save(() => respreadAndSave(deps, active, editor, 'adjusted'), done, fail);
              }}
            >
              {t('inst.planAgain')}
            </button>
          </div>
        </div>
      )}
      <form
        noValidate
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!items) {
            setProblem('empty');
            return;
          }
          setProblem(null);
          save(
            () =>
              saveSchedule(deps, active, editor, {
                frequency,
                reason: editor.versions.length === 0 ? 'created' : 'adjusted',
                items,
              }),
            done,
            fail,
          );
        }}
      >
        <h2 className="card-title">{t('inst.addSchedule')}</h2>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="schedule-count">
              {t('inst.count')}
            </label>
            <input
              id="schedule-count"
              className="input"
              dir="ltr"
              inputMode="numeric"
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="schedule-frequency">
              {t('inst.frequency')}
            </label>
            <select
              id="schedule-frequency"
              className="input"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as InstallmentFrequency)}
            >
              {INSTALLMENT_FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {t(`inst.frequency.${f}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="schedule-first">
              {t('inst.firstDue')}
            </label>
            <input
              id="schedule-first"
              className="input"
              type="date"
              value={first}
              onChange={(e) => setFirst(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="schedule-interest">
            {t('inst.interest')}
          </label>
          <input
            id="schedule-interest"
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={interest}
            onChange={(e) => setInterest(e.target.value)}
          />
        </div>
        {items && (
          <ol className="history" data-testid="schedule-preview">
            {items.map((item, n) => (
              <li className="history-item" key={item.dueDate + String(n)}>
                <span className="history-label">
                  {t('inst.row', { n: String(n + 1) })} ·{' '}
                  {formatLocalDate(item.dueDate, language, dates)}
                </span>
                <span className="history-delta">{money(item.expectedPrincipalMinor)}</span>
              </li>
            ))}
          </ol>
        )}
        {problem !== null && (
          <p className="field-error" role="alert">
            {t(scheduleMessageOf(problem))}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            {t('inst.saveSchedule')}
          </button>
        </div>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Early settlement (D4, Q5)
// ---------------------------------------------------------------------------------------------

export function EarlySettlementScreen() {
  const id = useScreenParams('debtSettle').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const screen = useQuery({
    queryKey: ['debts', 'settle', id, instance],
    queryFn: async () => {
      const found = await earlySettlementScreen(deps, active, id ?? '');
      if (!found) throw new DebtError('nothingOwed', `debt ${id} owes nothing`);
      return found;
    },
    enabled: id !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (id === undefined) return <DebtNotFound />;
  if (!screen.data) {
    return (
      <Loading
        title={t('settle.title')}
        failed={screen.isError}
        onRetry={() => void screen.refetch()}
      />
    );
  }
  return <EarlySettlementForm screen={screen.data} />;
}

function EarlySettlementForm({ screen }: { screen: Settlement }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const { debt } = screen.editor;
  const money = useMoney(debt.currency);
  const [form, setForm] = useState<EarlySettlementForm>(screen.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const { save, cancelled } = useBoundSave(debt.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<EarlySettlementForm>) => setForm((f) => ({ ...f, ...changes }));
  const preview = earlySettlementFormPreview(screen, form);

  return (
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('settle.title')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => saveEarlySettlement(deps, active, screen, form, key),
            () => {
              toast.saved();
              router.replace(debtHref(debt.id));
            },
            (err) => setProblem(debtIssueOf(err)),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="settle-wallet">
            {t('settle.wallet')}
          </label>
          <select
            id="settle-wallet"
            className="input"
            value={form.walletId}
            aria-invalid={problem === 'wallet' || undefined}
            onChange={(e) => set({ walletId: e.target.value })}
          >
            <option value="">—</option>
            {screen.wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        {screen.charges.map((c) => (
          <div className="field" key={c.chargeId}>
            <label className="label" htmlFor={`settle-rebate-${c.chargeId}`}>
              {t('settle.rebateFor', { kind: t(`inst.chargeKind.${c.kind}`) })}
            </label>
            <input
              id={`settle-rebate-${c.chargeId}`}
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.rebates[c.chargeId] ?? ''}
              aria-describedby={`settle-rebate-hint-${c.chargeId}`}
              onChange={(e) => set({ rebates: { ...form.rebates, [c.chargeId]: e.target.value } })}
            />
            <p className="hint" id={`settle-rebate-hint-${c.chargeId}`}>
              {t('inst.rebateLeft', { amount: money(c.leftMinor) })}
            </p>
          </div>
        ))}
        <div className="field">
          <label className="label" htmlFor="settle-discount">
            {t('settle.discount')}
          </label>
          <input
            id="settle-discount"
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={form.discount}
            aria-describedby="settle-discount-hint"
            onChange={(e) => set({ discount: e.target.value })}
          />
          <p className="hint" id="settle-discount-hint">
            {t('settle.discountHint')}
          </p>
        </div>
        {form.discount.trim() !== '' && (
          <div className="field">
            <label className="label" htmlFor="settle-reason">
              {t('settle.discountReason')}
            </label>
            <input
              id="settle-reason"
              className="input"
              value={form.discountReason}
              onChange={(e) => set({ discountReason: e.target.value })}
            />
          </div>
        )}
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="settle-fee">
              {t('settle.fee')}
            </label>
            <input
              id="settle-fee"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.fee}
              onChange={(e) => set({ fee: e.target.value })}
            />
          </div>
          {form.fee.trim() !== '' && (
            <div className="field">
              <label className="label" htmlFor="settle-fee-category">
                {t('settle.feeCategory')}
              </label>
              <select
                id="settle-fee-category"
                className="input"
                value={form.feeCategoryId}
                aria-invalid={problem === 'interestCategory' || undefined}
                onChange={(e) => set({ feeCategoryId: e.target.value })}
              >
                <option value="">—</option>
                {screen.expenseCategories.map((o) => (
                  <option key={o.category.id} value={o.category.id}>
                    {o.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="field">
          <label className="label" htmlFor="settle-date">
            {t('settle.date')}
          </label>
          <input
            id="settle-date"
            className="input"
            type="datetime-local"
            value={form.localDateTime}
            onChange={(e) => set({ localDateTime: e.target.value })}
          />
          <HijriHint value={form.localDateTime} />
        </div>

        {preview ? (
          <div className="card" role="status" data-testid="settle-preview">
            <dl className="facts">
              <Line label={t('settle.owed')} value={money(preview.owedMinor)} />
              {preview.rebateMinor > 0 && (
                <Line label={t('inst.rebates')} value={money(preview.rebateMinor)} />
              )}
              {preview.discountMinor > 0 && (
                <Line label={t('settle.discount')} value={money(preview.discountMinor)} />
              )}
              {preview.feeMinor > 0 && (
                <Line label={t('settle.fee')} value={money(preview.feeMinor)} />
              )}
              <Line
                label={t('settle.final')}
                value={money(preview.finalPaymentMinor)}
                testId="settle-final"
              />
              <Line label={t('settle.walletChange')} value={money(preview.walletChangeMinor)} />
              <Line label={t('settle.remaining')} value={money(preview.remainingAfterMinor)} />
            </dl>
          </div>
        ) : (
          <p className="field-error" role="alert">
            {t('settle.invalid')}
          </p>
        )}
        {problem !== null && (
          <p className="field-error" role="alert">
            {t(debtMessageOf(problem))}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy || !preview}>
            {t('settle.confirm')}
          </button>
        </div>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// A charge on a debt (D6)
// ---------------------------------------------------------------------------------------------

export function ChargeScreen() {
  const id = useScreenParams('debtCharge').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'charge', id, instance],
    queryFn: async () => {
      const found = await chargeEditor(deps, active, id ?? '');
      if (!found) throw new DebtError('chargeReceivable', `debt ${id} takes no charge`);
      return found;
    },
    enabled: id !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (id === undefined) return <DebtNotFound />;
  if (!editor.data) {
    return (
      <Loading
        title={t('charge.title')}
        failed={editor.isError}
        onRetry={() => void editor.refetch()}
      />
    );
  }
  return <ChargeForm editor={editor.data} />;
}

function ChargeForm({ editor: loaded }: { editor: ChargeEditor }) {
  const editor = usePinned(loaded, ['chargeId', 'transactionId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState(editor.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const { save, cancelled } = useBoundSave(editor.debt.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<typeof form>) => setForm((f) => ({ ...f, ...changes }));
  return (
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('charge.title')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => saveCharge(deps, active, editor, form, key),
            () => {
              toast.saved();
              router.replace(debtHref(editor.debt.id));
            },
            (err) => setProblem(debtIssueOf(err)),
          );
        }}
      >
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="charge-kind">
              {t('inst.chargeKind')}
            </label>
            <select
              id="charge-kind"
              className="input"
              value={form.kind}
              onChange={(e) => set({ kind: e.target.value as typeof form.kind })}
            >
              {CHARGE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`inst.chargeKind.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="charge-amount">
              {t('inst.chargeAmount')}
            </label>
            <input
              id="charge-amount"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.amount}
              aria-invalid={problem === 'amount' || undefined}
              onChange={(e) => set({ amount: e.target.value })}
            />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="charge-how">
              {t('inst.chargeHow')}
            </label>
            <select
              id="charge-how"
              className="input"
              value={form.addedToDebt ? 'added' : 'now'}
              onChange={(e) => set({ addedToDebt: e.target.value === 'added' })}
            >
              <option value="added">{t('inst.chargeAdded')}</option>
              <option value="now">{t('inst.chargePaidNow')}</option>
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="charge-wallet">
              {t('inst.wallet')}
            </label>
            <select
              id="charge-wallet"
              className="input"
              value={form.walletId}
              aria-invalid={problem === 'wallet' || undefined}
              onChange={(e) => set({ walletId: e.target.value })}
            >
              <option value="">—</option>
              {editor.wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="charge-category">
              {t('inst.category')}
            </label>
            <select
              id="charge-category"
              className="input"
              value={form.categoryId}
              aria-invalid={problem === 'category' || undefined}
              onChange={(e) => set({ categoryId: e.target.value })}
            >
              {editor.expenseCategories.map((o) => (
                <option key={o.category.id} value={o.category.id}>
                  {o.fullName}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="charge-date">
              {t('settle.date')}
            </label>
            <input
              id="charge-date"
              className="input"
              type="datetime-local"
              value={form.localDateTime}
              onChange={(e) => set({ localDateTime: e.target.value })}
            />
          </div>
        </div>
        {problem !== null && (
          <p className="field-error" role="alert">
            {t(debtMessageOf(problem))}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            {t('charge.save')}
          </button>
        </div>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Debt detail parts (S15): financing breakdown, schedule, charges, history, actions
// ---------------------------------------------------------------------------------------------

type DetailDialog =
  | { kind: 'correct' }
  | { kind: 'rebate'; chargeId: string; leftMinor: number }
  | { kind: 'voidCharge'; chargeId: string };

/** Links to the installment actions a debt allows. */
export function InstallmentActions({ detail }: { detail: DebtDetail }) {
  const { t } = useLanguage();
  const { debt } = detail.summary;
  if (debt.status !== 'posted' || debt.writeOff !== null) return null;
  const owes = detail.summary.outstandingMinor > 0;
  return (
    <>
      {owes && (
        <Link className="button-secondary link-button" href={settleHref(debt.id)}>
          {t('inst.settleEarly')}
        </Link>
      )}
      {owes && (
        <Link className="button-secondary link-button" href={scheduleHref(debt.id)}>
          {detail.schedule ? t('inst.lower') : t('inst.addSchedule')}
        </Link>
      )}
      {debt.direction === 'payable' && (
        <Link className="button-secondary link-button" href={chargeHref(debt.id)}>
          {t('charge.title')}
        </Link>
      )}
    </>
  );
}

export function InstallmentSections({ detail }: { detail: DebtDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const { debt } = detail.summary;
  const money = useMoney(debt.currency);
  const [dialog, setDialog] = useState<DetailDialog | null>(null);
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-107 (ADR-047): a dialog's action is bound to this debt when the dialog opens.
  const action = useRecordAction(debt.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const openDialog = (next: DetailDialog) => {
    setDialog(next);
    setBound(action.bind());
    setCancelled(false);
    setProblem(null);
  };
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    setCancelled(false);
    runBound(action, bound, debt.id, work, {
      busy: setBusy,
      done: () => setDialog(null),
      failed: (err) => setProblem(debtIssueOf(err)),
      cancelled: () => {
        setDialog(null);
        setCancelled(true);
      },
    });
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
      {cancelled && <ActionCancelled />}
      {f && (
        <div className="card" data-testid="financing">
          <h2 className="card-title">{t('inst.breakdown')}</h2>
          <dl className="facts">
            {detail.purchase && (
              <Line
                label={t('inst.purchase')}
                value={
                  <Link href={detailHref({ type: 'transaction', id: detail.purchase.id })}>
                    {detail.purchase.note ?? t('inst.openPurchase')}
                  </Link>
                }
              />
            )}
            {detail.sourceAsset && (
              <Line
                label={t('inst.asset')}
                value={
                  <Link href={assetHref(detail.sourceAsset.id)} data-testid="debt-source-asset">
                    {detail.sourceAsset.name}
                  </Link>
                }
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
            <Line label={t('inst.totalPaid')} value={money(paidTotal)} testId="financing-paid" />
            <Line label={t('inst.repayments')} value={money(f.repaymentsMinor)} />
            {(f.rebatesMinor > 0 || f.correctionsMinor !== 0) && (
              <Line label={t('inst.rebates')} value={money(f.correctionsMinor - f.rebatesMinor)} />
            )}
            {f.refundsOffDebtMinor > 0 && (
              <Line
                label={t('inst.refundsOffDebt')}
                value={money(f.refundsOffDebtMinor)}
                testId="financing-returns"
              />
            )}
            {f.forgivenMinor > 0 && (
              <Line
                label={t('inst.forgiven')}
                value={money(f.forgivenMinor)}
                testId="financing-forgiven"
              />
            )}
            {f.writtenOffMinor > 0 && (
              <Line label={t('inst.writtenOff')} value={money(f.writtenOffMinor)} />
            )}
            <Line label={t('inst.owed')} value={money(f.owedMinor)} testId="financing-owed" />
            {s && s.remainingInterestMinor > 0 && (
              <>
                <Line label={t('inst.remainingInterest')} value={money(s.remainingInterestMinor)} />
                <Line
                  label={t('inst.remainingPayable')}
                  value={money(f.owedMinor + s.remainingInterestMinor)}
                />
              </>
            )}
          </dl>
          {open && detail.purchase && (
            <div className="actions actions-start">
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  setAmount('');
                  openDialog({ kind: 'correct' });
                }}
              >
                {t('inst.correct')}
              </button>
            </div>
          )}
        </div>
      )}

      {s && (
        <div className="card" data-testid="schedule">
          <h2 className="card-title">{t('inst.scheduleTitle')}</h2>
          <p>
            {t('inst.progress', {
              paid: String(s.paidCount),
              count: String(s.rows.length),
            })}
          </p>
          <progress
            className="progress"
            max={Math.max(1, s.rows.length)}
            value={s.paidCount}
            aria-label={t('inst.progress', {
              paid: String(s.paidCount),
              count: String(s.rows.length),
            })}
          />
          {s.next && (
            <p data-testid="schedule-next">
              {t('inst.next', {
                amount: money(s.next.remainingMinor),
                date: date(s.next.item.dueDate),
              })}
            </p>
          )}
          {s.needsUpdate && open && (
            <p className="notice" role="status" data-testid="schedule-needs-update">
              {t('inst.needsUpdate')}{' '}
              <Link href={scheduleHref(debt.id)}>{t('inst.planAgain')}</Link>
            </p>
          )}
          {open && s.paidCount > 0 && <p className="hint">{t('inst.keepHint')}</p>}
          <ol className="history">
            {s.rows.map((row, n) => (
              <li
                key={row.item.id}
                className="history-item"
                data-testid="schedule-row"
                data-status={row.status}
              >
                <span className="history-label">
                  {t('inst.row', { n: String(n + 1) })} · {date(row.item.dueDate)}
                </span>
                <span className="history-delta">
                  <AmountText
                    money={{
                      currency: debt.currency,
                      amountMinor: row.item.expectedPrincipalMinor,
                    }}
                  />
                </span>
                <span className="hint">
                  <span className={row.status === 'overdue' ? 'badge badge-warning' : 'badge'}>
                    {t(`inst.status.${row.status}`)}
                  </span>
                  {row.status === 'partlyPaid' &&
                    ` · ${t('inst.rowPaid', {
                      paid: money(row.paidMinor),
                      expected: money(row.item.expectedPrincipalMinor),
                    })}`}
                </span>
              </li>
            ))}
          </ol>
          {s.versions.length > 1 && (
            <details>
              <summary>{t('inst.versions')}</summary>
              <ul className="history">
                {s.versions.map(({ version }) => (
                  <li key={version.id} className="history-item">
                    <span className="history-label">
                      {t('inst.version', {
                        n: String(version.number),
                        date: date(version.effectiveDate),
                      })}
                    </span>
                    <span className="hint">{t(`inst.reason.${version.reason}`)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {(debt.charges ?? []).length > 0 && (
        <div className="card" data-testid="charges">
          <h2 className="card-title">{t('inst.chargesTitle')}</h2>
          <ul className="history">
            {(debt.charges ?? []).map((c) => {
              const rebated = c.rebates.reduce((sum, r) => sum + r.amountMinor, 0);
              const left = rebatableCharges(debt).find((x) => x.chargeId === c.id);
              return (
                <li
                  key={c.id}
                  className="history-item"
                  data-testid="charge-row"
                  data-voided={c.status === 'void' || undefined}
                >
                  <span className="history-label">{t(`inst.chargeKind.${c.kind}`)}</span>
                  <span className="history-delta">{money(c.amountMinor)}</span>
                  <span className="hint">
                    {date(c.occurredLocalDate)} ·{' '}
                    {c.addedToDebt ? t('inst.chargeAddedTag') : t('inst.chargePaidTag')}
                    {rebated > 0 && ` · ${t('inst.chargeRebated', { amount: money(rebated) })}`}
                    {c.status === 'void' && (
                      <>
                        {' '}
                        <span className="badge badge-voided">{t('debt.payment.voided')}</span>
                      </>
                    )}
                  </span>
                  {open && c.status === 'posted' && (
                    <div className="actions actions-start">
                      {left && (
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() => {
                            setAmount('');
                            openDialog({
                              kind: 'rebate',
                              chargeId: c.id,
                              leftMinor: left.leftMinor,
                            });
                          }}
                        >
                          {t('inst.rebate')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={() => openDialog({ kind: 'voidCharge', chargeId: c.id })}
                      >
                        {t('inst.voidCharge')}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {detail.pastWriteOffs.length > 0 && (
        <div className="card" data-testid="write-off-history">
          <h2 className="card-title">{t('inst.writeOffHistory')}</h2>
          <ul className="history">
            {detail.pastWriteOffs.map((w) => (
              <li key={w.recordedAt} className="history-item">
                <span className="history-label">{date(w.occurredLocalDate)}</span>
                <span className="history-delta">{money(w.amountMinor)}</span>
                <span className="hint">
                  {w.reason ?? ''}
                  {w.reason ? ' · ' : ''}
                  {t('inst.reopened', {
                    date: date(localDateOf(w.reopenedAt, active.profile.timeZone)),
                  })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(dialog?.kind === 'correct' || dialog?.kind === 'rebate') && (
        <div
          className="card"
          role="dialog"
          aria-labelledby="inst-dialog-title"
          data-testid="inst-dialog"
        >
          <h2 className="card-title" id="inst-dialog-title">
            {dialog.kind === 'correct' ? t('inst.correct') : t('inst.rebate')}
          </h2>
          <p className="hint">
            {dialog.kind === 'correct' ? t('inst.correctHint') : t('inst.rebateHint')}
          </p>
          <div className="field">
            <label className="label" htmlFor="inst-dialog-amount">
              {dialog.kind === 'correct' ? t('inst.newPrice') : t('inst.chargeAmount')}
            </label>
            <input
              id="inst-dialog-amount"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={amount}
              autoFocus
              onChange={(e) => setAmount(e.target.value)}
            />
            {dialog.kind === 'rebate' && (
              <p className="hint">{t('inst.rebateLeft', { amount: money(dialog.leftMinor) })}</p>
            )}
          </div>
          {problem !== null && (
            <p className="field-error" role="alert">
              {t(debtMessageOf(problem))}
            </p>
          )}
          <div className="actions actions-start">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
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
            >
              {t('common.save')}
            </button>
            <button type="button" className="button-secondary" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {dialog?.kind === 'voidCharge' && (
        <ConfirmDialog
          message={t('inst.voidChargeConfirm')}
          confirmLabel={t('inst.voidCharge')}
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const chargeId = dialog.chargeId;
            run(() => voidDebtCharge(deps, active, debt, chargeId, deps.ids.newId()));
          }}
        />
      )}
    </>
  );
}
