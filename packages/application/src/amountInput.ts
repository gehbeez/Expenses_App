import { currencyInfo, type CurrencyCode } from '@expense-planner/contracts';
import { DomainError, parseAmount } from '@expense-planner/domain';

/**
 * A signed amount as the user typed it ("1250.50", "-300"; empty means zero) in minor
 * units of `currency`. More decimals than the currency allows are rejected, never rounded.
 * Returns null when the text is not a valid amount.
 */
export function parseSignedAmountInput(text: string, currency: CurrencyCode): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  const negative = trimmed.startsWith('-');
  try {
    const { amountMinor } = parseAmount(
      negative ? trimmed.slice(1) : trimmed,
      currencyInfo(currency),
    );
    return negative ? -amountMinor : amountMinor;
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

/** Decimal places the currency allows, for input messages. */
export function currencyDecimals(currency: CurrencyCode): number {
  return currencyInfo(currency).exponent;
}
