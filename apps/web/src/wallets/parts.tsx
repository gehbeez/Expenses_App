'use client';

import { WalletError, currencyDecimals, type WalletProblem } from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';

export const WALLET_TYPES = ['cash', 'bank', 'credit', 'other'] as const;

export type Problem = WalletProblem | 'generic';

export function problemOf(error: unknown): Problem {
  return error instanceof WalletError ? error.problem : 'generic';
}

export const FIELD_MESSAGES: Partial<Record<Problem, MessageKey>> = {
  name: 'onboarding.error.walletName',
  currency: 'onboarding.error.currency',
  conflict: 'wallet.error.conflict',
  notFound: 'wallet.error.notFound',
  inUse: 'wallet.inUse',
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

/** Message for a problem; amounts mention the currency's decimal places. */
export function ProblemText({
  problem,
  currency,
  id,
}: {
  problem: Problem | null;
  currency?: CurrencyCode;
  id?: string;
}) {
  const { t } = useLanguage();
  // EP-041: the bank and credit fields show their own errors beside them.
  if (
    !problem ||
    problem === 'type' ||
    problem === 'cardsOfOtherKind' ||
    [
      'bankName',
      'accountLast4',
      'creditLimit',
      'statementDay',
      'paymentDueDay',
      'details',
    ].includes(problem)
  )
    return null;
  const text =
    problem === 'amount'
      ? t('onboarding.error.openingBalance', {
          digits: String(currencyDecimals(currency ?? 'SAR')),
        })
      : t(FIELD_MESSAGES[problem] ?? 'error.generic');
  return (
    <p className="field-error" id={id} role="alert">
      {text}
    </p>
  );
}

/** Signed amount input: typed left to right in both languages (EP-003a, EP-008). */
export function AmountField({
  id,
  label,
  value,
  onChange,
  invalid,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  hint?: string;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        dir="ltr"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        aria-invalid={invalid}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function TypeSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="field">
      <label className="label" htmlFor="wallet-type">
        {t('wallet.type')}
      </label>
      <select
        id="wallet-type"
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {WALLET_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`walletType.${type}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
