'use client';

import type { Money } from '@expense-planner/contracts';
import { formatAmount } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';

/**
 * The only way the web shows an amount (EP-003a spike 4): the number runs LTR in its own
 * isolate, the currency is isolated, and the whole amount takes the interface direction.
 * Income and expense carry a text label as well as a colour (ADR-012).
 */
export function AmountText({ money, kind }: { money: Money; kind?: 'income' | 'expense' }) {
  const { language, t } = useLanguage();
  const amount = formatAmount(money, language);
  return (
    <span className={kind ? `amount amount-${kind}` : 'amount'}>
      {kind && <span className="amount-kind">{t(`amount.${kind}`)}</span>}
      <bdi dir={amount.direction} className="amount-value" data-testid="amount">
        {amount.segments.map((segment, index) =>
          segment.kind === 'literal' ? (
            segment.text
          ) : (
            <bdi
              key={index}
              dir={segment.kind === 'number' ? 'ltr' : undefined}
              data-part={segment.kind}
            >
              {segment.text}
            </bdi>
          ),
        )}
      </bdi>
    </span>
  );
}
