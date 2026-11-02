// EP-003a spike only: a stand-in for the domain money rules in ADR-001, used to check
// that the same arithmetic gives identical results in every runtime. Not production code.

/** ISO 4217 minor-unit exponents for the currencies the probes use. */
export const CURRENCY_EXPONENT: Readonly<Record<string, number>> = {
  SAR: 2,
  USD: 2,
  KWD: 3,
  JPY: 0,
};

function assertSafe(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} is not a safe integer: ${value}`);
  }
}

/** Adds two minor-unit amounts; throws RangeError instead of losing precision. */
export function checkedAdd(a: number, b: number): number {
  assertSafe(a, 'a');
  assertSafe(b, 'b');
  const sum = a + b;
  assertSafe(sum, 'sum');
  return sum;
}

/** Multiplies two integers; throws RangeError instead of losing precision. */
export function checkedMul(a: number, b: number): number {
  assertSafe(a, 'a');
  assertSafe(b, 'b');
  const product = a * b;
  assertSafe(product, 'product');
  return product;
}

/** Integer division rounded half away from zero (ADR-001). */
export function divRoundHalfAwayFromZero(numerator: number, denominator: number): number {
  assertSafe(numerator, 'numerator');
  assertSafe(denominator, 'denominator');
  if (denominator <= 0) {
    throw new RangeError(`denominator must be positive: ${denominator}`);
  }
  // `%` is exact for safe integers, so the quotient below is exact too.
  const remainder = numerator % denominator;
  const quotient = (numerator - remainder) / denominator;
  if (2 * Math.abs(remainder) >= denominator) {
    return quotient + Math.sign(numerator);
  }
  return quotient;
}

/** Parses a non-negative decimal rate string such as "3.75" into integer units and a scale. */
export function parseDecimal(text: string): { units: number; scale: number } {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new RangeError(`not a decimal string: ${text}`);
  }
  const fraction = match[2] ?? '';
  const units = Number(`${match[1] ?? ''}${fraction}`);
  assertSafe(units, 'rate units');
  return { units, scale: fraction.length };
}

/**
 * Converts a minor-unit amount by a decimal rate string, keeping the same exponent
 * on both sides, rounding half away from zero.
 */
export function applyRate(minor: number, rate: string): number {
  const { units, scale } = parseDecimal(rate);
  return divRoundHalfAwayFromZero(checkedMul(minor, units), 10 ** scale);
}
