'use client';

import type { CurrencyCode } from '@expense-planner/contracts';
import { AmountText } from '../components/AmountText.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

/** Gross and refunds under a net expense figure, shown only when refunds exist (ADR-025). */
export function RefundLines({
  currency,
  grossMinor,
  refundsMinor,
}: {
  currency: CurrencyCode;
  grossMinor: number;
  refundsMinor: number;
}) {
  const { t } = useLanguage();
  if (refundsMinor === 0) return null;
  return (
    <span className="refund-lines" data-testid="refund-lines">
      <span className="hint">
        {t('report.gross')}: <AmountText money={{ currency, amountMinor: grossMinor }} />
      </span>
      <span className="hint">
        {t('report.refunds')}: <AmountText money={{ currency, amountMinor: refundsMinor }} />
      </span>
    </span>
  );
}

/** ADR-049 (EP-113, P5): gross income and returned under net income, only when returns exist. */
export function IncomeReturnLines({
  currency,
  grossMinor,
  returnedMinor,
}: {
  currency: CurrencyCode;
  grossMinor: number;
  returnedMinor: number;
}) {
  const { t } = useLanguage();
  if (returnedMinor === 0) return null;
  return (
    <span className="refund-lines" data-testid="income-return-lines">
      <span className="hint">
        {t('report.grossIncome')}: <AmountText money={{ currency, amountMinor: grossMinor }} />
      </span>
      <span className="hint">
        {t('report.incomeReturned')}:{' '}
        <AmountText money={{ currency, amountMinor: returnedMinor }} />
      </span>
    </span>
  );
}
