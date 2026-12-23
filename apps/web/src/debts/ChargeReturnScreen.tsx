'use client';

// ADR-049 (EP-113): give back a paid charge on money lent. One return, from one wallet in the
// debt's currency, reviewed and then confirmed as one command. With several payments the user
// enters each part (P3). The rules, limits and figures live in `@expense-planner/application`.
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
import { formatAmount, formatLocalDate, type MessageKey } from '@expense-planner/ui';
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
import { useDates } from '../language/useDates.ts';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useScreenParams } from '../navigation/screenParams.ts';
import { DebtNotFound } from './DebtNotFound.tsx';
import { debtHref } from './parts.ts';

const messageOf = (issue: ChargeReturnIssue): MessageKey =>
  `chargeReturn.error.${issue}` as MessageKey;

/** Field issues, shown at their field; the rest show next to the actions. */
const FIELD: readonly ChargeReturnIssue[] = ['wallet', 'amount', 'parts', 'date', 'note'];

export function ChargeReturnScreen() {
  const params = useScreenParams('debtChargeReturn');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'chargeReturn', params.id, params.charge, instance],
    queryFn: async () => {
      const found = await chargeReturnEditor(deps, active, params.id ?? '', params.charge ?? '');
      if (!found) throw new Error('nothing to return');
      return found;
    },
    enabled: params.id !== undefined && params.charge !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (params.id === undefined || params.charge === undefined) return <DebtNotFound />;
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S15">
        <h1 className="screen-title">{t('chargeReturn.title')}</h1>
        <ScreenError
          message={t('chargeReturn.error.notFound')}
          onRetry={() => void editor.refetch()}
        />
      </section>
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
  const router = useRouter();
  const [form, setForm] = useState<ChargeReturnForm>(editor.initial);
  const [review, setReview] = useState<ChargeReturnPreview | null>(null);
  const [problem, setProblem] = useState<ChargeReturnIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  // ADR-047: bound to the debt the form opened on.
  const { save, cancelled } = useBoundSave(editor.debt.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<ChargeReturnForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setReview(null);
  };
  const currency = editor.debt.currency;
  const digits = String(currencyInfo(currency).exponent);
  const money = (amountMinor: number) => formatAmount({ currency, amountMinor }, language).text;
  const several = editor.shares.length > 1;
  // What is left to place across the parts, worked out as the user types; quiet while unfinished.
  const balance = ((): { leftMinor: number } | null => {
    if (!several) return null;
    try {
      const p = chargeReturnPreview(editor, form);
      return { leftMinor: p.amountMinor - p.partsMinor };
    } catch {
      return null;
    }
  })();
  const invalid = (...issues: ChargeReturnIssue[]) =>
    (problem !== null && issues.includes(problem)) || undefined;
  const fieldError = (...issues: ChargeReturnIssue[]) =>
    problem !== null && issues.includes(problem) ? (
      <p className="field-error" role="alert">
        {t(messageOf(problem), { digits })}
      </p>
    ) : null;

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
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('chargeReturn.title')}
      </h1>
      <p className="hint">{t('chargeReturn.intro')}</p>
      <dl className="facts card">
        <div className="fact">
          <dt>{t('chargeReturn.paid')}</dt>
          <dd>{money(editor.paidMinor)}</dd>
        </div>
        {editor.returnedMinor > 0 && (
          <div className="fact">
            <dt>{t('chargeReturn.returned')}</dt>
            <dd>{money(editor.returnedMinor)}</dd>
          </div>
        )}
        <div className="fact" data-testid="charge-returnable">
          <dt>{t('chargeReturn.returnable')}</dt>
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
            () => saveChargeReturn(deps, active, editor, form, key),
            () => {
              toast.saved();
              router.replace(debtHref(editor.debt.id));
            },
            (err) => {
              setReview(null);
              setProblem(chargeReturnIssueOf(err));
            },
          );
        }}
      >
        <fieldset className="field" disabled={review !== null}>
          <div className="field-row">
            <div className="field">
              <CurrencyAmountInput
                id="charge-return-amount"
                compact
                label={
                  <>
                    {t('chargeReturn.amount')} ({currency})
                  </>
                }
                value={form.amount}
                currency={currency}
                onChange={(value) => set({ amount: value })}
                invalid={invalid('amount', 'overPaid')}
              />
              {fieldError('amount')}
            </div>
            <div className="field">
              <label className="label" htmlFor="charge-return-wallet">
                {t('chargeReturn.wallet')}
              </label>
              <select
                id="charge-return-wallet"
                className="input"
                value={form.walletId}
                aria-invalid={invalid('wallet', 'currency')}
                onChange={(e) => set({ walletId: e.target.value })}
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
          {several && (
            <fieldset className="field" data-testid="charge-return-parts">
              <legend className="label">{t('chargeReturn.parts')}</legend>
              <p className="hint">{t('chargeReturn.partsHint')}</p>
              {editor.shares.map((share) => {
                const id = `charge-return-part-${share.paymentId}`;
                return (
                  <div className="field" key={share.paymentId}>
                    <CurrencyAmountInput
                      id={id}
                      compact
                      label={
                        <>
                          {t('chargeReturn.part', {
                            date: formatLocalDate(share.paymentLocalDate, language, dates),
                            wallet: share.paymentWalletName,
                          })}
                        </>
                      }
                      value={form.parts[share.paymentId] ?? ''}
                      currency={currency}
                      onChange={(value) =>
                        set({ parts: { ...form.parts, [share.paymentId]: value } })
                      }
                      invalid={invalid('parts')}
                      describedBy={`${id}-hint`}
                    />
                    <p className="hint" id={`${id}-hint`}>
                      {t('chargeReturn.partCan', { amount: money(share.returnableMinor) })}
                    </p>
                  </div>
                );
              })}
              {balance !== null && (
                <p className="hint" aria-live="polite" data-testid="charge-return-left">
                  {balance.leftMinor === 0
                    ? t('chargeReturn.partsDone')
                    : balance.leftMinor > 0
                      ? t('chargeReturn.partsLeft', { amount: money(balance.leftMinor) })
                      : t('chargeReturn.partsOver', { amount: money(-balance.leftMinor) })}
                </p>
              )}
              {fieldError('parts')}
            </fieldset>
          )}
          <div className="field">
            <label className="label" htmlFor="charge-return-date">
              {t('chargeReturn.date')}
            </label>
            <input
              id="charge-return-date"
              className="input"
              type="datetime-local"
              value={form.localDateTime}
              aria-invalid={invalid('date', 'beforePayment', 'future')}
              onChange={(e) => set({ localDateTime: e.target.value })}
            />
            <HijriHint value={form.localDateTime} />
            {fieldError('date')}
          </div>
          <div className="field">
            <label className="label" htmlFor="charge-return-note">
              {t('chargeReturn.note')}
            </label>
            <textarea
              id="charge-return-note"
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
          <div className="card" role="status" data-testid="charge-return-review">
            <h2 className="card-title">{t('chargeReturn.reviewTitle')}</h2>
            <p>
              {t('chargeReturn.reviewCash', {
                amount: money(review.amountMinor),
                wallet: review.walletName,
              })}
            </p>
            <p>{t('chargeReturn.reviewIncome', { amount: money(review.amountMinor) })}</p>
            <p>{t('chargeReturn.reviewOwed')}</p>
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
