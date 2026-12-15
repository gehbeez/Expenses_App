'use client';

// EP-017 (ADR-052, D8): S04 "Pay from several wallets". 2 to 10 payments in one currency, each
// with its wallet, amount and an optional card of that wallet. Save checks them; the category or
// split, person, tags, event and "For" belong to the whole purchase.
import {
  parsePositiveAmount,
  type PurchasePaymentForm,
  type TransactionEditor,
} from '@expense-planner/application';
import { MAX_GROUP_PAYMENTS, MIN_GROUP_PAYMENTS } from '@expense-planner/contracts';
import { cardLabel, formatAmount, toIsolatedText } from '@expense-planner/ui';
import { WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

const EMPTY: PurchasePaymentForm = { walletId: '', amount: '', cardId: '' };

/** The total of the payments typed so far, or null while one is not a valid amount. */
export function purchaseTotalMinor(
  editor: TransactionEditor,
  payments: readonly PurchasePaymentForm[],
): number | null {
  const currency = editor.wallets.find((w) => w.id === payments[0]?.walletId)?.currency;
  if (!currency) return null;
  let total = 0;
  for (const p of payments) {
    const minor = parsePositiveAmount(p.amount, currency);
    if (minor === null) return null;
    total += minor;
  }
  return total;
}

export function PurchasePayments({
  editor,
  payments,
  invalid,
  onChange,
}: {
  editor: TransactionEditor;
  payments: PurchasePaymentForm[];
  invalid: boolean;
  onChange: (payments: PurchasePaymentForm[]) => void;
}) {
  const { t, language } = useLanguage();
  const currency = editor.wallets.find((w) => w.id === payments[0]?.walletId)?.currency;
  const total = purchaseTotalMinor(editor, payments);
  const update = (i: number, changes: Partial<PurchasePaymentForm>) =>
    onChange(payments.map((p, j) => (j === i ? { ...p, ...changes } : p)));
  // Active wallets only; after the first, only wallets in its currency (one currency, D8).
  const choices = (i: number): WalletChoice[] =>
    editor.wallets
      .filter((w) => w.archivedAt === null)
      .filter((w) => i === 0 || currency === undefined || w.currency === currency)
      .filter((w) => !payments.some((p, j) => j !== i && p.walletId === w.id))
      .map((w) => ({ id: w.id, name: w.name, type: w.type, currency: w.currency }));
  return (
    <fieldset className="field split-lines" data-testid="purchase-payments">
      <legend className="label">{t('purchase.legend')}</legend>
      <ol className="split-list">
        {payments.map((p, i) => {
          const n = String(i + 1);
          const cards = (editor.cards ?? []).filter((c) => c.card.walletId === p.walletId);
          return (
            <li key={i} className="split-line card" data-testid="purchase-payment-line">
              <p className="split-line-title">{t('purchase.payment', { n })}</p>
              <WalletSelector
                id={`purchase-wallet-${i}`}
                label={t('purchase.wallet', { n })}
                wallets={choices(i)}
                value={p.walletId || null}
                onChange={(walletId) => update(i, { walletId, cardId: '' })}
              />
              <div className="field">
                <label className="label" htmlFor={`purchase-amount-${i}`}>
                  {t('purchase.amount', { n })}
                </label>
                <input
                  id={`purchase-amount-${i}`}
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  autoComplete="off"
                  value={p.amount}
                  aria-invalid={invalid || undefined}
                  onChange={(e) => update(i, { amount: e.target.value })}
                />
              </div>
              {cards.length > 0 && (
                <div className="field">
                  <label className="label" htmlFor={`purchase-card-${i}`}>
                    {t('purchase.card', { n })}
                  </label>
                  <select
                    id={`purchase-card-${i}`}
                    className="input"
                    value={p.cardId}
                    onChange={(e) => update(i, { cardId: e.target.value })}
                  >
                    <option value="">{t('purchase.noCard')}</option>
                    {cards.map(({ card }) => (
                      <option key={card.id} value={card.id}>
                        {cardLabel(card, language)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {payments.length > MIN_GROUP_PAYMENTS && (
                <div className="actions split-line-actions">
                  <button
                    type="button"
                    className="button-secondary button-compact"
                    onClick={() => onChange(payments.filter((_, j) => j !== i))}
                  >
                    {t('purchase.remove', { n })}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="hint" role="status" aria-live="polite" data-testid="purchase-total">
        {total !== null && currency
          ? t('purchase.total', {
              amount: toIsolatedText(formatAmount({ currency, amountMinor: total }, language)),
            })
          : ''}
      </p>
      {payments.length < MAX_GROUP_PAYMENTS && (
        <button
          type="button"
          className="button-secondary button-compact"
          onClick={() => onChange([...payments, EMPTY])}
        >
          {t('purchase.add')}
        </button>
      )}
    </fieldset>
  );
}
