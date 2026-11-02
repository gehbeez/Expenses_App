// Money rules from ADR-001: integer minor units as safe integers with checked arithmetic,
// half-away-from-zero rounding, and decimal-string rates. Never binary floating point.
import type { CurrencyInfo, DecimalRate, Money } from '@expense-planner/contracts';
import { DomainError } from './errors.ts';

function assertSafe(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new DomainError('AMOUNT_OVERFLOW', `${label} is not a safe integer: ${value}`);
  }
}

export function checkedAdd(a: number, b: number): number {
  assertSafe(a, 'a');
  assertSafe(b, 'b');
  const sum = a + b;
  assertSafe(sum, 'sum');
  return sum;
}

export function checkedSubtract(a: number, b: number): number {
  assertSafe(b, 'b');
  return checkedAdd(a, -b);
}

export function checkedMultiply(a: number, b: number): number {
  assertSafe(a, 'a');
  assertSafe(b, 'b');
  const product = a * b;
  assertSafe(product, 'product');
  return product;
}

/** Integer division rounded half away from zero (ADR-001). */
export function divideRoundHalfAwayFromZero(numerator: number, denominator: number): number {
  assertSafe(numerator, 'numerator');
  assertSafe(denominator, 'denominator');
  if (denominator <= 0) {
    throw new DomainError('VALIDATION_FAILED', `denominator must be positive: ${denominator}`);
  }
  // `%` is exact for safe integers, so the quotient below is exact too.
  const remainder = numerator % denominator;
  const quotient = (numerator - remainder) / denominator;
  return 2 * Math.abs(remainder) >= denominator ? quotient + Math.sign(numerator) : quotient;
}

function parseUnsignedDecimal(text: string): { units: number; scale: number } {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new DomainError('VALIDATION_FAILED', `not a decimal number: ${text}`);
  }
  const fraction = match[2] ?? '';
  const units = Number(`${match[1] ?? ''}${fraction}`);
  assertSafe(units, 'decimal');
  return { units, scale: fraction.length };
}

/**
 * Multiplies a minor-unit amount by a decimal-string rate and rounds half away from zero.
 * Both sides use the same exponent; callers rescale between currencies explicitly.
 */
export function applyRate(amountMinor: number, rate: DecimalRate): number {
  const { units, scale } = parseUnsignedDecimal(rate);
  return divideRoundHalfAwayFromZero(checkedMultiply(amountMinor, units), 10 ** scale);
}

/**
 * Parses a user-entered amount such as "12.5" into minor units of the currency. More
 * fraction digits than the currency allows are rejected, never rounded silently. The
 * input is unsigned: the transaction kind gives the direction.
 */
export function parseAmount(text: string, currency: CurrencyInfo): Money {
  const { units, scale } = parseUnsignedDecimal(text.trim());
  if (scale > currency.exponent) {
    throw new DomainError(
      'VALIDATION_FAILED',
      `${currency.code} allows ${currency.exponent} decimal places, got ${scale}`,
    );
  }
  return {
    currency: currency.code,
    amountMinor: checkedMultiply(units, 10 ** (currency.exponent - scale)),
  };
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new DomainError('CURRENCY_MISMATCH', `cannot combine ${a.currency} and ${b.currency}`);
  }
}

export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { currency: a.currency, amountMinor: checkedAdd(a.amountMinor, b.amountMinor) };
}

export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { currency: a.currency, amountMinor: checkedSubtract(a.amountMinor, b.amountMinor) };
}

/** Sums amounts of one currency; an empty list sums to zero in `currency`. */
export function sumMoney(currency: CurrencyInfo, amounts: readonly Money[]): Money {
  return amounts.reduce(addMoney, { currency: currency.code, amountMinor: 0 });
}
