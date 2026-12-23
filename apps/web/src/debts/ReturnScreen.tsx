'use client';

// ADR-048 (Batch 10 PR B, EP-104): Return of an installment purchase. One refund total split
// between cash back to a wallet and an amount off what is owed, reviewed and then confirmed as
// one command (D2). The rules, limits and figures live in `@expense-planner/application`.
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
import { formatAmount, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { usePinned } from '../app-state/usePinned.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { HijriHint } from '../language/HijriHint.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useScreenParams } from '../navigation/screenParams.ts';
import { detailHref } from '../transactions/parts.ts';
import { DebtNotFound } from './DebtNotFound.tsx';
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

export const returnMessageOf = (issue: ReturnIssue): MessageKey =>
  issue === 'nothingToReturn' || issue === 'overOwed' || issue === 'notFound'
    ? (`return.error.${issue}` as MessageKey)
    : REFUND_ISSUES.has(issue)
      ? (`refund.error.${issue}` as MessageKey)
      : debtMessageOf(issue as DebtIssue);

export function ReturnScreen() {
  const id = useScreenParams('debtReturn').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'return', id, instance],
    queryFn: async () => {
      const found = await returnEditor(deps, active, id ?? '');
      if (!found) throw new Error(`purchase ${id} cannot be returned`);
      return found;
    },
    enabled: id !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (id === undefined) return <DebtNotFound />;
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S04">
        <h1 className="screen-title">{t('return.title')}</h1>
        <ScreenError message={t('return.error.notFound')} onRetry={() => void editor.refetch()} />
      </section>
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
  const router = useRouter();
  const [form, setForm] = useState<ReturnForm>(editor.initial);
  const [review, setReview] = useState<ReturnPreview | null>(null);
  const [problem, setProblem] = useState<ReturnIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  // ADR-047: bound to the purchase the form opened on.
  const { save, cancelled } = useBoundSave(editor.purchase.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<ReturnForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setReview(null);
  };
  const currency = editor.purchase.currency;
  const text = (amountMinor: number, c = currency) =>
    formatAmount({ currency: c, amountMinor }, language).text;
  const wallet = editor.wallets.find((w) => w.id === form.walletId) ?? null;
  const cross = wallet !== null && wallet.currency !== currency;
  // The limit on what can come off the debt, for the date chosen; quiet while the form is unfinished.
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
  const invalid = (...issues: ReturnIssue[]) =>
    (problem !== null && issues.includes(problem)) || undefined;
  const fieldError = (...issues: ReturnIssue[]) =>
    problem !== null && issues.includes(problem) ? (
      <p className="field-error" role="alert">
        {t(returnMessageOf(problem))}
      </p>
    ) : null;
  const FIELD: readonly ReturnIssue[] = [
    'wallet',
    'amount',
    'appliedAmount',
    'rate',
    'amountOrRateNeeded',
    'overOwed',
    'date',
    'note',
  ];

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
    <section className="screen" data-screen-id="S04" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('return.title')}
      </h1>
      <p className="hint">{t('return.intro')}</p>
      <dl className="facts card">
        <div className="fact">
          <dt>{editor.purchase.note ?? t('inst.purchase')}</dt>
          <dd>{text(editor.purchase.amountMinor)}</dd>
        </div>
        <div className="fact" data-testid="return-refundable">
          <dt>{t('refund.refundable')}</dt>
          <dd>{text(editor.refundableMinor)}</dd>
        </div>
        <div className="fact" data-testid="return-owed">
          <dt>{t('inst.owed')}</dt>
          <dd>{text(editor.owedMinor)}</dd>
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
            () => saveReturn(deps, active, editor, form, key),
            () => {
              toast.saved();
              router.replace(detailHref({ type: 'transaction', id: editor.purchase.id }));
            },
            (err) => {
              setReview(null);
              setProblem(returnIssueOf(err));
            },
          );
        }}
      >
        <fieldset className="field" disabled={review !== null}>
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="return-wallet">
                {t('return.wallet')}
              </label>
              <select
                id="return-wallet"
                className="input"
                value={form.walletId}
                aria-invalid={invalid('wallet')}
                onChange={(e) => set({ walletId: e.target.value })}
              >
                <option value="">{t('return.noWallet')}</option>
                {editor.wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} {w.currency}
                  </option>
                ))}
              </select>
              {fieldError('wallet')}
            </div>
            {form.walletId !== '' && (
              <div className="field">
                <CurrencyAmountInput
                  id="return-wallet-amount"
                  compact
                  label={
                    <>
                      {t('return.walletAmount')} {wallet && ` (${wallet.currency})`}
                    </>
                  }
                  value={form.walletAmount}
                  currency={wallet?.currency ?? currency}
                  onChange={(value) => set({ walletAmount: value })}
                  invalid={invalid('amount')}
                />
                {fieldError('amount')}
              </div>
            )}
          </div>
          {cross && wallet && (
            <div className="field-row">
              <div className="field">
                <CurrencyAmountInput
                  id="return-applied"
                  compact
                  label={<>{t('refund.applied', { currency })}</>}
                  value={form.appliedAmount}
                  currency={currency}
                  onChange={(value) => set({ appliedAmount: value })}
                  invalid={invalid('appliedAmount', 'amountOrRateNeeded')}
                  describedBy="return-applied-hint"
                />
                <p className="hint" id="return-applied-hint">
                  {t('refund.applied.hint')}
                </p>
                {fieldError('appliedAmount', 'amountOrRateNeeded')}
              </div>
              <div className="field">
                <label className="label" htmlFor="return-rate">
                  {t('refund.rate', { to: currency, from: wallet.currency })}
                </label>
                <input
                  id="return-rate"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.rate}
                  aria-invalid={invalid('rate')}
                  onChange={(e) => set({ rate: e.target.value })}
                />
                {fieldError('rate')}
              </div>
            </div>
          )}
          <div className="field">
            {editor.debtPartBlocked === null ? (
              <>
                <CurrencyAmountInput
                  id="return-debt-amount"
                  compact
                  label={
                    <>
                      {t('return.debtAmount')} ({editor.debt.currency})
                    </>
                  }
                  value={form.debtAmount}
                  currency={editor.debt.currency}
                  onChange={(debtAmount) => set({ debtAmount })}
                  invalid={invalid('overOwed')}
                  describedBy="return-debt-hint"
                />
                {limitMinor !== null && (
                  <p className="hint" id="return-debt-hint" data-testid="return-debt-limit">
                    {t('return.debtLimit', { amount: text(limitMinor) })}
                  </p>
                )}
                {fieldError('overOwed')}
              </>
            ) : (
              <>
                <label className="label" htmlFor="return-debt-amount">
                  {t('return.debtAmount')} ({editor.debt.currency})
                </label>
                <p className="hint" id="return-debt-amount" data-testid="return-debt-blocked">
                  {t(`return.debtBlocked.${editor.debtPartBlocked}`)}
                </p>
              </>
            )}
          </div>
          <div className="field">
            <label className="label" htmlFor="return-date">
              {t('return.date')}
            </label>
            <input
              id="return-date"
              className="input"
              type="datetime-local"
              value={form.localDateTime}
              aria-invalid={invalid('date')}
              onChange={(e) => set({ localDateTime: e.target.value })}
            />
            <HijriHint value={form.localDateTime} />
            {fieldError('date')}
          </div>
          <div className="field">
            <label className="label" htmlFor="return-note">
              {t('return.note')}
            </label>
            <textarea
              id="return-note"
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
          <div className="card" role="status" data-testid="return-review">
            <h2 className="card-title">{t('return.reviewTitle')}</h2>
            {review.walletMinor > 0 && wallet && (
              <p>
                {t('return.reviewWallet', {
                  amount: text(review.walletMinor, wallet.currency),
                  wallet: review.walletName,
                })}
              </p>
            )}
            {review.debtMinor > 0 && (
              <p>
                {t('return.reviewDebt', {
                  amount: text(review.debtMinor),
                  owed: text(review.owedAfterMinor),
                })}
              </p>
            )}
            <p>{t('return.reviewExpense', { amount: text(review.totalMinor) })}</p>
            <p className="hint">
              {t('return.reviewLeft', { amount: text(review.refundableAfterMinor) })}
            </p>
          </div>
        )}

        {cancelled && <ActionCancelled />}
        {problem !== null && !FIELD.includes(problem) && (
          <p className="field-error" role="alert">
            {t(returnMessageOf(problem))}
          </p>
        )}
        <div className="actions">
          {review === null ? (
            <button type="submit" className="button-primary">
              {t('return.review')}
            </button>
          ) : (
            <>
              <button type="submit" className="button-primary" disabled={busy}>
                {t('return.confirm')}
              </button>
              <button type="button" className="button-secondary" onClick={() => setReview(null)}>
                {t('return.change')}
              </button>
            </>
          )}
        </div>
      </form>
    </section>
  );
}
