'use client';

// ADR-050 (EP-116): give back part or all of an income. One return, from any active wallet,
// reviewed and then confirmed as one command. A split income takes each category's part, typed or
// spread in proportion. The rules, limits and figures live in `@expense-planner/application`.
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
import { formatAmount, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { HijriHint } from '../language/HijriHint.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useScreenParams } from '../navigation/screenParams.ts';
import { EntryNotFound } from './EntryNotFound.tsx';
import { detailHref } from './parts.ts';

const messageOf = (issue: IncomeReturnIssue): MessageKey =>
  `incomeReturn.error.${issue}` as MessageKey;

/** Field issues, shown at their field; the rest show next to the actions. */
const FIELD: readonly IncomeReturnIssue[] = [
  'wallet',
  'amount',
  'appliedAmount',
  'rate',
  'lines',
  'date',
  'note',
];

export function IncomeReturnScreen() {
  const params = useScreenParams('incomeReturn');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['transactions', 'incomeReturn', params.id, instance],
    queryFn: async () => {
      const found = await incomeReturnEditor(deps, active, params.id ?? '');
      if (!found) throw new Error('nothing to return');
      return found;
    },
    enabled: params.id !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (params.id === undefined) return <EntryNotFound refund={false} />;
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S05">
        <h1 className="screen-title">{t('incomeReturn.title')}</h1>
        <ScreenError
          message={t('incomeReturn.error.notFound')}
          onRetry={() => void editor.refetch()}
        />
      </section>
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
  const router = useRouter();
  const [form, setForm] = useState<IncomeReturnForm>(editor.initial);
  const [review, setReview] = useState<IncomeReturnPreview | null>(null);
  const [problem, setProblem] = useState<IncomeReturnIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  // ADR-047: bound to the income the form opened on.
  const { save, cancelled } = useBoundSave(editor.income.id, setBusy);
  useFocusFirstInvalid(problem, busy);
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
  // What is left to place across typed lines, worked out as the user types; quiet while unfinished.
  const left = ((): number | null => {
    if (!editor.split || !typedLines) return null;
    try {
      const p = incomeReturnPreview(editor, form);
      return p.appliedMinor - p.linesMinor;
    } catch {
      return null;
    }
  })();
  const invalid = (...issues: IncomeReturnIssue[]) =>
    (problem !== null && issues.includes(problem)) || undefined;
  const fieldError = (...issues: IncomeReturnIssue[]) =>
    problem !== null && issues.includes(problem) ? (
      <p className="field-error" role="alert">
        {t(messageOf(problem), { digits })}
      </p>
    ) : null;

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
    <section className="screen" data-screen-id="S05" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('incomeReturn.title')}
      </h1>
      <p className="hint">{t('incomeReturn.intro')}</p>
      <dl className="facts card">
        <div className="fact">
          <dt>{t('incomeReturn.received')}</dt>
          <dd>{money(editor.receivedMinor)}</dd>
        </div>
        {editor.returnedMinor > 0 && (
          <div className="fact">
            <dt>{t('incomeReturn.returned')}</dt>
            <dd>{money(editor.returnedMinor)}</dd>
          </div>
        )}
        <div className="fact" data-testid="income-returnable">
          <dt>{t('incomeReturn.returnable')}</dt>
          <dd>{money(editor.returnableMinor)}</dd>
        </div>
      </dl>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (review === null) {
            startReview();
            return;
          }
          setProblem(null);
          save(
            () => saveIncomeReturn(deps, active, editor, form, key),
            () => {
              toast.saved();
              router.replace(detailHref({ type: 'transaction', id: editor.income.id }));
            },
            (err) => {
              setReview(null);
              setProblem(incomeReturnIssueOf(err));
            },
          );
        }}
      >
        <fieldset className="field" disabled={review !== null}>
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="income-return-amount">
                {t('incomeReturn.amount')} ({wallet?.currency ?? currency})
              </label>
              <input
                id="income-return-amount"
                className="input"
                dir="ltr"
                inputMode="decimal"
                value={form.amount}
                aria-invalid={invalid('amount', 'overCap')}
                onChange={(e) => set({ amount: e.target.value })}
              />
              {fieldError('amount')}
            </div>
            <div className="field">
              <label className="label" htmlFor="income-return-wallet">
                {t('incomeReturn.wallet')}
              </label>
              <select
                id="income-return-wallet"
                className="input"
                value={form.walletId}
                aria-invalid={invalid('wallet')}
                onChange={(e) => set({ walletId: e.target.value, appliedAmount: '', rate: '' })}
              >
                {editor.wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} {w.currency}
                  </option>
                ))}
              </select>
              {fieldError('wallet')}
            </div>
          </div>
          {cross && wallet && (
            <div className="field-row" data-testid="income-return-cross">
              <div className="field">
                <label className="label" htmlFor="income-return-applied">
                  {t('incomeReturn.applied', { currency })}
                </label>
                <input
                  id="income-return-applied"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.appliedAmount}
                  aria-invalid={invalid('appliedAmount', 'amountOrRateNeeded')}
                  aria-describedby="income-return-applied-hint"
                  onChange={(e) => set({ appliedAmount: e.target.value })}
                />
                <p className="hint" id="income-return-applied-hint">
                  {t('incomeReturn.applied.hint')}
                </p>
                {fieldError('appliedAmount')}
              </div>
              <div className="field">
                <label className="label" htmlFor="income-return-rate">
                  {t('refund.rate', { to: currency, from: wallet.currency })}
                </label>
                <input
                  id="income-return-rate"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.rate}
                  aria-invalid={invalid('rate', 'amountOrRateNeeded')}
                  onChange={(e) => set({ rate: e.target.value })}
                />
                {fieldError('rate')}
              </div>
            </div>
          )}
          {editor.split && (
            <fieldset className="field" data-testid="income-return-lines">
              <legend className="label">
                {t('incomeReturn.lines')} ({currency})
              </legend>
              <p className="hint">{t('incomeReturn.linesHint')}</p>
              {editor.lines.map((line) => {
                const id = `income-return-line-${line.categoryId}`;
                return (
                  <div className="field" key={line.categoryId}>
                    <label className="label" htmlFor={id}>
                      {line.categoryName ?? '—'}
                    </label>
                    <input
                      id={id}
                      className="input"
                      dir="ltr"
                      inputMode="decimal"
                      value={form.lines[line.categoryId] ?? ''}
                      aria-invalid={invalid('lines')}
                      aria-describedby={`${id}-hint`}
                      onChange={(e) =>
                        set({ lines: { ...form.lines, [line.categoryId]: e.target.value } })
                      }
                    />
                    <p className="hint" id={`${id}-hint`}>
                      {t('incomeReturn.lineCan', { amount: money(line.returnableMinor) })}
                    </p>
                  </div>
                );
              })}
              {left !== null && (
                <p className="hint" aria-live="polite" data-testid="income-return-left">
                  {left === 0
                    ? t('incomeReturn.linesDone')
                    : left > 0
                      ? t('incomeReturn.linesLeft', { amount: money(left) })
                      : t('incomeReturn.linesOver', { amount: money(-left) })}
                </p>
              )}
              {fieldError('lines')}
            </fieldset>
          )}
          <div className="field">
            <label className="label" htmlFor="income-return-date">
              {t('chargeReturn.date')}
            </label>
            <input
              id="income-return-date"
              className="input"
              type="datetime-local"
              value={form.localDateTime}
              aria-invalid={invalid('date', 'beforeIncome', 'future')}
              onChange={(e) => set({ localDateTime: e.target.value })}
            />
            <HijriHint value={form.localDateTime} />
            {fieldError('date')}
          </div>
          <div className="field">
            <label className="label" htmlFor="income-return-note">
              {t('chargeReturn.note')}
            </label>
            <textarea
              id="income-return-note"
              className="input textarea"
              rows={2}
              value={form.note}
              aria-invalid={invalid('note')}
              onChange={(e) => set({ note: e.target.value })}
            />
            {fieldError('note')}
          </div>
        </fieldset>

        {review !== null && (
          <div className="card" role="status" data-testid="income-return-review">
            <h2 className="card-title">{t('chargeReturn.reviewTitle')}</h2>
            <p>
              {review.affectsBalance
                ? t('chargeReturn.reviewCash', {
                    amount: money(review.amountMinor, review.walletCurrency),
                    wallet: review.walletName,
                  })
                : t('incomeReturn.reviewExcluded')}
            </p>
            <p>{t('chargeReturn.reviewIncome', { amount: money(review.appliedMinor) })}</p>
            {editor.split && (
              <p data-testid="income-return-review-lines">
                {t('incomeReturn.reviewLines', {
                  lines: review.lines
                    .map((l) => `${nameOf(l.categoryId)} ${money(l.amountMinor)}`)
                    .join(' · '),
                })}
              </p>
            )}
            <p>{t('incomeReturn.reviewKept')}</p>
            <p className="hint">
              {t('chargeReturn.reviewLeft', { amount: money(review.returnableAfterMinor) })}
            </p>
          </div>
        )}

        {cancelled && <ActionCancelled />}
        {problem !== null && !FIELD.includes(problem) && (
          <p className="field-error" role="alert">
            {t(messageOf(problem), { digits })}
          </p>
        )}
        <div className="actions">
          {review === null ? (
            <button type="submit" className="button-primary">
              {t('chargeReturn.review')}
            </button>
          ) : (
            <>
              <button type="submit" className="button-primary" disabled={busy}>
                {t('chargeReturn.confirm')}
              </button>
              <button type="button" className="button-secondary" onClick={() => setReview(null)}>
                {t('chargeReturn.change')}
              </button>
            </>
          )}
        </div>
      </form>
    </section>
  );
}
