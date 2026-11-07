'use client';

import {
  openRecurringEditor,
  saveRecurringRule,
  scheduleFieldsFor,
  type EntryType,
  type RecurringEditor,
  type RecurringEndKind,
  type RecurringForm,
} from '@expense-planner/application';
import type { Priority, RecurringFrequency } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { AmountField } from '../wallets/parts.tsx';
import { editorRequestOf, recMessage, recProblemOf, ruleHref, type RecProblem } from './parts.ts';

const TYPES: readonly EntryType[] = ['expense', 'income', 'transfer'];
const FREQUENCIES: readonly RecurringFrequency[] = ['daily', 'weekly', 'monthly', 'yearly'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];
const ENDS: readonly RecurringEndKind[] = ['none', 'until', 'count'];
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** S20 rule editor: new, edit from a date, or "Make recurring" (EP-032). */
export function RuleEditorScreen() {
  const params = useSearchParams();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  // Read once: a draft handed over from S04 is taken from memory only once.
  const [request] = useState(() => editorRequestOf(new URLSearchParams(params.toString())));
  const editor = useQuery({
    queryKey: ['recurring', 'editor', params.toString()],
    queryFn: () => openRecurringEditor(deps, active, request),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S20">
        <h1 className="screen-title">{t('screen.S20')}</h1>
        <p className="field-error" role="alert">
          {t(recMessage(recProblemOf(editor.error)))}
        </p>
      </section>
    );
  }
  return <EditorForm editor={editor.data} />;
}

function EditorForm({ editor }: { editor: RecurringEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<RecurringForm>(editor.form);
  const [problem, setProblem] = useState<RecProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<RecurringForm>) => setForm((f) => ({ ...f, ...changes }));
  const isTransfer = form.type === 'transfer';
  const categories = form.type === 'transfer' ? [] : editor.categories[form.type];
  const source = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const crossCurrency =
    isTransfer && source && destination && source.currency !== destination.currency;
  const error = (...fields: RecProblem[]) =>
    problem !== null && fields.includes(problem) ? (
      <p className="field-error" role="alert">
        {t(recMessage(problem))}
      </p>
    ) : null;
  const FIELD_PROBLEMS: RecProblem[] = [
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
  ];

  return (
    <section className="screen" data-screen-id="S20" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t(editor.rule ? 'rec.editTitle' : 'rec.newTitle')}
      </h1>
      <p className="hint">{t('rec.hint')}</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          saveRecurringRule(deps, active, editor, form)
            .then((rule) => router.replace(ruleHref(rule.id)))
            .catch((err: unknown) => setProblem(recProblemOf(err)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="field">
          <label className="label" htmlFor="rule-title">
            {t('rec.title')}
          </label>
          <input
            id="rule-title"
            className="input"
            value={form.title}
            maxLength={80}
            aria-invalid={problem === 'title'}
            onChange={(e) => set({ title: e.target.value })}
          />
          {error('title')}
        </div>
        <fieldset className="field">
          <legend className="label">{t('tx.type')}</legend>
          <div className="segmented" role="radiogroup" aria-label={t('tx.type')}>
            {TYPES.map((type) => (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={form.type === type}
                className="segment"
                // An edit keeps the type, as the entries it records do.
                disabled={editor.rule !== null && type !== form.type}
                onClick={() =>
                  set({ type, categoryId: '', priority: type === 'expense' ? form.priority : null })
                }
              >
                {t(`tx.type.${type}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <AmountField
          id="rule-amount"
          label={t('tx.amount')}
          value={form.amount}
          onChange={(amount) => set({ amount })}
          invalid={problem === 'amount'}
        />
        {error('amount')}
        <div className="field">
          <label className="label" htmlFor="rule-wallet">
            {t(isTransfer ? 'tx.from' : 'tx.wallet')}
          </label>
          <select
            id="rule-wallet"
            className="input"
            value={form.walletId}
            aria-invalid={problem === 'wallet'}
            onChange={(e) => set({ walletId: e.target.value })}
          >
            <option value="">{t('tx.chooseWallet')}</option>
            {editor.wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {`${w.name} (${w.currency})`}
              </option>
            ))}
          </select>
          {error('wallet')}
        </div>
        {isTransfer && (
          <div className="field">
            <label className="label" htmlFor="rule-destination">
              {t('tx.to')}
            </label>
            <select
              id="rule-destination"
              className="input"
              value={form.destinationWalletId}
              aria-invalid={problem === 'destinationWallet'}
              onChange={(e) => set({ destinationWalletId: e.target.value })}
            >
              <option value="">{t('tx.chooseWallet')}</option>
              {editor.wallets
                .filter((w) => w.id !== form.walletId)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {`${w.name} (${w.currency})`}
                  </option>
                ))}
            </select>
            {error('destinationWallet')}
            {crossCurrency && <p className="hint">{t('rec.crossCurrency')}</p>}
          </div>
        )}
        {isTransfer && (
          <>
            <AmountField
              id="rule-fee"
              label={t('tx.fee')}
              value={form.fee}
              onChange={(fee) => set({ fee })}
              invalid={problem === 'fee'}
              hint={t('tx.fee.hint')}
            />
            {error('fee')}
          </>
        )}
        {!isTransfer && (
          <div className="field">
            <label className="label" htmlFor="rule-category">
              {t('tx.category')}
            </label>
            <select
              id="rule-category"
              className="input"
              value={form.categoryId}
              aria-invalid={problem === 'category'}
              onChange={(e) => set({ categoryId: e.target.value })}
            >
              <option value="">{t('tx.chooseCategory')}</option>
              {categories.map((o) => (
                <option key={o.category.id} value={o.category.id}>
                  {o.fullName}
                </option>
              ))}
            </select>
            {error('category')}
          </div>
        )}
        {form.type === 'expense' && (
          <div className="field">
            <label className="label" htmlFor="rule-priority">
              {t('tx.priority')}
            </label>
            <select
              id="rule-priority"
              className="input"
              value={form.priority ?? ''}
              onChange={(e) => set({ priority: (e.target.value || null) as Priority | null })}
            >
              <option value="">{t('priority.none')}</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`priority.${p}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="rule-note">
            {t('tx.note')}
          </label>
          <textarea
            id="rule-note"
            className="input textarea"
            rows={2}
            value={form.note}
            onChange={(e) => set({ note: e.target.value })}
          />
          {error('note')}
        </div>
        {!isTransfer && (
          <div className="field">
            <label className="check">
              <input
                type="checkbox"
                checked={form.excludeFromBalance}
                onChange={(e) => set({ excludeFromBalance: e.target.checked })}
              />
              <span>{t('tx.exclude')}</span>
            </label>
          </div>
        )}

        <fieldset className="field">
          <legend className="label">{t('rec.frequency')}</legend>
          <div
            className="segmented segmented-wrap"
            role="radiogroup"
            aria-label={t('rec.frequency')}
          >
            {FREQUENCIES.map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={form.frequency === f}
                className="segment"
                onClick={() => set(scheduleFieldsFor(f, form.startDate))}
              >
                {t(`rec.freq.${f}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="field">
          <label className="label" htmlFor="rule-interval">
            {t('rec.interval')}
          </label>
          <input
            id="rule-interval"
            className="input"
            dir="ltr"
            inputMode="numeric"
            value={form.interval}
            aria-invalid={problem === 'interval'}
            aria-describedby="rule-interval-hint"
            onChange={(e) => set({ interval: e.target.value })}
          />
          <p className="hint" id="rule-interval-hint">
            {t('rec.interval.hint')}
          </p>
          {error('interval')}
        </div>
        {form.frequency === 'weekly' && (
          <fieldset className="field">
            <legend className="label">{t('rec.weekdays')}</legend>
            <div className="checks">
              {WEEKDAYS.map((d) => (
                <label key={d} className="check">
                  <input
                    type="checkbox"
                    checked={form.weekdays.includes(d)}
                    onChange={(e) =>
                      set({
                        weekdays: e.target.checked
                          ? [...form.weekdays, d].sort((a, b) => a - b)
                          : form.weekdays.filter((x) => x !== d),
                      })
                    }
                  />
                  <span>{t(`weekday.${d}` as MessageKey)}</span>
                </label>
              ))}
            </div>
            {error('weekdays')}
          </fieldset>
        )}
        {form.frequency === 'yearly' && (
          <div className="field">
            <label className="label" htmlFor="rule-month">
              {t('rec.month')}
            </label>
            <select
              id="rule-month"
              className="input"
              value={form.month}
              onChange={(e) => set({ month: e.target.value })}
            >
              {MONTHS.map((m) => (
                <option key={m} value={String(m)}>
                  {t(`month.${m}` as MessageKey)}
                </option>
              ))}
            </select>
            {error('month')}
          </div>
        )}
        {(form.frequency === 'monthly' || form.frequency === 'yearly') && (
          <div className="field">
            <label className="label" htmlFor="rule-day">
              {t('rec.dayOfMonth')}
            </label>
            <input
              id="rule-day"
              className="input"
              dir="ltr"
              inputMode="numeric"
              value={form.dayOfMonth}
              aria-invalid={problem === 'dayOfMonth'}
              onChange={(e) => set({ dayOfMonth: e.target.value })}
            />
            <p className="hint">{t('rec.dayOfMonth.hint')}</p>
            {error('dayOfMonth')}
          </div>
        )}
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="rule-start">
              {t('rec.start')}
            </label>
            <input
              id="rule-start"
              className="input"
              type="date"
              dir="ltr"
              value={form.startDate}
              aria-invalid={problem === 'startDate'}
              onChange={(e) =>
                // The weekday, day and month follow a new start date, as when choosing a
                // frequency.
                set({
                  startDate: e.target.value,
                  ...scheduleFieldsFor(form.frequency, e.target.value),
                })
              }
            />
            {error('startDate')}
          </div>
          <div className="field">
            <label className="label" htmlFor="rule-time">
              {t('rec.time')}
            </label>
            <input
              id="rule-time"
              className="input"
              type="time"
              dir="ltr"
              value={form.localTime}
              aria-invalid={problem === 'time'}
              onChange={(e) => set({ localTime: e.target.value })}
            />
            <p className="hint">{t('rec.time.hint')}</p>
            {error('time')}
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="rule-end">
            {t('rec.end')}
          </label>
          <select
            id="rule-end"
            className="input"
            value={form.endKind}
            onChange={(e) => set({ endKind: e.target.value as RecurringEndKind })}
          >
            {ENDS.map((k) => (
              <option key={k} value={k}>
                {t(`rec.end.${k}`)}
              </option>
            ))}
          </select>
        </div>
        {form.endKind === 'until' && (
          <div className="field">
            <label className="label" htmlFor="rule-end-date">
              {t('rec.endDate')}
            </label>
            <input
              id="rule-end-date"
              className="input"
              type="date"
              dir="ltr"
              value={form.endDate}
              aria-invalid={problem === 'endDate'}
              onChange={(e) => set({ endDate: e.target.value })}
            />
            {error('endDate')}
          </div>
        )}
        {form.endKind === 'count' && (
          <div className="field">
            <label className="label" htmlFor="rule-end-count">
              {t('rec.endCount')}
            </label>
            <input
              id="rule-end-count"
              className="input"
              dir="ltr"
              inputMode="numeric"
              value={form.endCount}
              aria-invalid={problem === 'endCount'}
              onChange={(e) => set({ endCount: e.target.value })}
            />
            <p className="hint">{t('rec.endCount.hint')}</p>
            {error('endCount')}
          </div>
        )}
        <fieldset className="field">
          <legend className="label">{t('rec.mode')}</legend>
          <div className="segmented" role="radiogroup" aria-label={t('rec.mode')}>
            {(['confirm', 'automatic'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={form.postingMode === m}
                className="segment"
                disabled={m === 'automatic' && Boolean(crossCurrency)}
                onClick={() => set({ postingMode: m })}
              >
                {t(`rec.mode.${m}`)}
              </button>
            ))}
          </div>
          <p className="hint">{t('rec.mode.hint')}</p>
          {error('automaticCrossCurrency')}
        </fieldset>
        {editor.rule && (
          <div className="field">
            <label className="label" htmlFor="rule-from">
              {t('rec.effectiveFrom')}
            </label>
            <input
              id="rule-from"
              className="input"
              type="date"
              dir="ltr"
              min={editor.today}
              value={form.effectiveFrom}
              aria-invalid={problem === 'effectiveDate'}
              onChange={(e) => set({ effectiveFrom: e.target.value })}
            />
            <p className="hint">{t('rec.effectiveFrom.hint')}</p>
            {error('effectiveDate')}
          </div>
        )}
        {problem !== null &&
          !FIELD_PROBLEMS.includes(problem) &&
          problem !== 'automaticCrossCurrency' && (
            <p className="field-error" role="alert">
              {t(recMessage(problem))}
            </p>
          )}
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </section>
  );
}
