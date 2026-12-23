'use client';

import { ReminderField } from '../reminders/ReminderField.tsx';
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
import type { Priority, RecurringFrequency } from '@expense-planner/contracts';
import { normalizeSearchText } from '@expense-planner/domain';
import { categoryLook, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useMalformedParam, useScreenParams } from '../navigation/screenParams.ts';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { AmountField } from '../wallets/parts.tsx';
import { CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import {
  RECURRING_HREF,
  editorRequestOf,
  recMessage,
  recProblemOf,
  ruleHref,
  type RecProblem,
} from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { NamedSelector } from '../merchants/MerchantSelector.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';

const TYPES: readonly EntryType[] = ['expense', 'income', 'transfer'];
const FREQUENCIES: readonly RecurringFrequency[] = ['daily', 'weekly', 'monthly', 'yearly'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];
const ENDS: readonly RecurringEndKind[] = ['none', 'until', 'count'];
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/**
 * S20 rule editor: new, edit from a date, or "Make recurring" (EP-032). EP-107: the request is in
 * the address fragment (ADR-046); the page starts the screen again for each request
 * (RecordScope), so the request read once below is always the address's.
 */
export function RuleEditorScreen() {
  const malformed = useMalformedParam('ruleEdit', 'id', 'template', 'entry');
  return malformed ? (
    <RecordNotFound
      screenId="S20"
      title="screen.S20"
      message="rec.error.notFound"
      list={{ href: RECURRING_HREF, label: 'screen.S20' }}
    />
  ) : (
    <RuleEditorLoader />
  );
}

function RuleEditorLoader() {
  const params = new URLSearchParams(useScreenParams('ruleEdit'));
  const { deps, active } = useServices();
  const { t } = useLanguage();
  // Read once: a draft handed over from S04 is taken from memory only once.
  const [request] = useState(() => editorRequestOf(params));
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
        <ScreenError
          message={t(recMessage(recProblemOf(editor.error)))}
          onRetry={() => void editor.refetch()}
        />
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
  const toast = useToast();
  const [problem, setProblem] = useState<RecProblem | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstInvalid(problem, busy);
  // EP-107 (ADR-047): the save is bound to the rule or request the form opened on.
  const bound = useBoundSave(editor.rule?.id ?? 'new', setBusy);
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
  const error = (...fields: RecProblem[]) =>
    problem !== null && fields.includes(problem) ? (
      <p className="field-error" role="alert">
        {t(recMessage(problem))}
      </p>
    ) : null;
  const message = (field: RecProblem) => (problem === field ? t(recMessage(field)) : null);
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
  const walletChoices: WalletChoice[] = editor.wallets.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
  }));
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
      {bound.cancelled && <ActionCancelled />}
      <p className="hint">{t('rec.hint')}</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          bound.save(
            async () => {
              const rule = await saveRecurringRule(deps, active, editor, form);
              // Written right after the rule, as its own write (as a transaction's person is).
              if (!isTransfer || editor.assetId !== null) {
                await setRuleAsset(deps, active, rule.id, isTransfer ? null : assetId || null);
              }
              return rule;
            },
            (rule) => {
              toast.saved();
              router.replace(ruleHref(rule.id));
            },
            (err: unknown) => setProblem(recProblemOf(err)),
          );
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
          <SegmentedControl
            label={t('tx.type')}
            value={form.type}
            options={TYPES.map((type) => ({
              value: type,
              label: t(`tx.type.${type}`),
              // An edit keeps the type, as the entries it records do.
              disabled: editor.rule !== null && type !== form.type,
            }))}
            onChange={(type) =>
              set({ type, categoryId: '', priority: type === 'expense' ? form.priority : null })
            }
          />
        </fieldset>
        <CurrencyAmountInput
          id="rule-amount"
          label={t('tx.amount')}
          value={form.amount}
          currency={source?.currency ?? ''}
          onChange={(amount) => set({ amount })}
          error={message('amount')}
        />
        {/* Batch 2 (B2-3): the S04 pickers. */}
        <div className="picker-pair">
          <WalletSelector
            id="rule-wallet"
            label={t(isTransfer ? 'tx.from' : 'tx.wallet')}
            wallets={walletChoices}
            value={form.walletId || null}
            onChange={(walletId) => set({ walletId })}
            error={message('wallet')}
          />
          {isTransfer ? (
            <WalletSelector
              id="rule-destination"
              label={t('tx.to')}
              wallets={walletChoices.filter((w) => w.id !== form.walletId)}
              value={form.destinationWalletId || null}
              onChange={(destinationWalletId) => set({ destinationWalletId })}
              error={message('destinationWallet')}
              hint={crossCurrency ? t('rec.crossCurrency') : undefined}
            />
          ) : (
            <CategorySelector
              id="rule-category"
              label={t('tx.category')}
              nodes={categoryNodes}
              value={form.categoryId || null}
              onChange={(categoryId) => set({ categoryId })}
              lookOf={lookOf}
              normalize={normalizeSearchText}
              error={message('category')}
            />
          )}
        </div>
        {isTransfer && (
          <>
            <AmountField
              id="rule-fee"
              currency={source?.currency ?? ''}
              label={t('tx.fee')}
              value={form.fee}
              onChange={(fee) => set({ fee })}
              invalid={problem === 'fee'}
              hint={t('tx.fee.hint')}
            />
            {error('fee')}
          </>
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
        {!isTransfer && (editor.assets.length > 0 || assetId !== '') && (
          <NamedSelector
            id="rule-asset"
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
            testId="rule-asset"
            onChange={(id) => setAssetId(id ?? '')}
          />
        )}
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
          <SegmentedControl
            wrap
            label={t('rec.frequency')}
            value={form.frequency}
            options={FREQUENCIES.map((f) => ({ value: f, label: t(`rec.freq.${f}`) }))}
            onChange={(f) => set(scheduleFieldsFor(f, form.startDate))}
          />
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
            <HijriHint value={form.startDate} />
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
            <HijriHint value={form.endDate} />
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
          <SegmentedControl
            label={t('rec.mode')}
            value={form.postingMode}
            options={(['confirm', 'automatic'] as const).map((m) => ({
              value: m,
              label: t(`rec.mode.${m}`),
              disabled: m === 'automatic' && Boolean(crossCurrency),
            }))}
            onChange={(m) => set({ postingMode: m })}
          />
          <p className="hint">{t('rec.mode.hint')}</p>
          {error('automaticCrossCurrency')}
        </fieldset>
        <ReminderField
          id="rule-reminder"
          value={form.reminderDaysBefore}
          onChange={(days) => set({ reminderDaysBefore: days })}
        />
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
            <HijriHint value={form.effectiveFrom} />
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
        <div className="actions form-bar">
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
