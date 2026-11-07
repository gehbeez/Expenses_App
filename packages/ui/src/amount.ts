// The one amount formatter (EP-003a spike 4 condition): every screen renders amounts through
// these parts, never `Intl` output directly. Digits come from the integer minor units, not
// from a binary float, so large amounts stay exact on every engine.
import { currencyInfo, type Money } from '@expense-planner/contracts';
import { directionOf, intlLocaleOf, type Direction, type Language } from './locale.ts';

/** `number` holds the digits (and the minus sign: digits are Western, ADR-011). */
export interface AmountSegment {
  kind: 'number' | 'currency' | 'literal';
  text: string;
}

export interface FormattedAmount {
  segments: AmountSegment[];
  /** Direction of the surrounding amount run: the interface language's direction. */
  direction: Direction;
  negative: boolean;
  /** Plain text without bidi controls, for accessibility labels and tests. */
  text: string;
}

const BIDI_MARKS = new Set([0x061c, 0x200e, 0x200f].map((code) => String.fromCharCode(code)));
const NUMBER_PARTS = new Set(['integer', 'group', 'decimal', 'fraction']);

function stripBidiMarks(value: string): string {
  return [...value].filter((ch) => !BIDI_MARKS.has(ch)).join('');
}

/** Exact unsigned digits of `|amountMinor|` with the locale's group and decimal symbols. */
function exactNumber(
  amountMinor: number,
  exponent: number,
  group: string,
  decimal: string,
): string {
  const digits = String(Math.abs(amountMinor)).padStart(exponent + 1, '0');
  const integer = digits.slice(0, digits.length - exponent);
  const fraction = digits.slice(digits.length - exponent);
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return exponent > 0 ? `${grouped}${decimal}${fraction}` : grouped;
}

export function formatAmount(money: Money, language: Language): FormattedAmount {
  if (!Number.isSafeInteger(money.amountMinor)) {
    throw new RangeError(`amountMinor is not a safe integer: ${money.amountMinor}`);
  }
  const { exponent } = currencyInfo(money.currency);
  const negative = money.amountMinor < 0;
  // Intl gives the layout (sign, currency, spacing) from a small sample of the same sign;
  // the digits themselves are then filled in exactly.
  const sample = new Intl.NumberFormat(intlLocaleOf(language), {
    style: 'currency',
    currency: money.currency,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).formatToParts(negative ? -1000 : 1000);
  const group = sample.find((p) => p.type === 'group')?.value ?? ',';
  const decimal = sample.find((p) => p.type === 'decimal')?.value ?? '.';
  const number = exactNumber(money.amountMinor, exponent, group, decimal);

  const segments: AmountSegment[] = [];
  let numberWritten = false;
  for (const part of sample) {
    const value = stripBidiMarks(part.value);
    if (value === '') continue;
    const last = segments[segments.length - 1];
    if (NUMBER_PARTS.has(part.type) || part.type === 'minusSign') {
      // Skip the rest of the sample number once the exact digits are in.
      if (NUMBER_PARTS.has(part.type) && numberWritten) continue;
      const text = NUMBER_PARTS.has(part.type) ? number : value;
      if (NUMBER_PARTS.has(part.type)) numberWritten = true;
      if (last?.kind === 'number') last.text += text;
      else segments.push({ kind: 'number', text });
      continue;
    }
    segments.push({ kind: part.type === 'currency' ? 'currency' : 'literal', text: value });
  }
  return {
    segments,
    direction: directionOf(language),
    negative,
    text: segments.map((s) => s.text).join(''),
  };
}

const LRI = String.fromCharCode(0x2066);
const RLI = String.fromCharCode(0x2067);
const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);

/**
 * The amount as one string with Unicode isolates, for React Native `Text`, which has no
 * `<bdi>`: the number runs LTR, the currency is isolated, and the whole amount takes the
 * interface direction (same structure the EP-003a spike verified on Android).
 */
export function toIsolatedText(amount: FormattedAmount): string {
  const inner = amount.segments
    .map((s) =>
      s.kind === 'number'
        ? `${LRI}${s.text}${PDI}`
        : s.kind === 'currency'
          ? `${FSI}${s.text}${PDI}`
          : s.text,
    )
    .join('');
  return `${amount.direction === 'rtl' ? RLI : LRI}${inner}${PDI}`;
}

/**
 * A ratio in basis points as a percentage with two decimals, e.g. 8667 → "86.67%" and
 * −2000 → "-20.00%". Integer arithmetic only; Western digits in both languages (ADR-011).
 * The sign and digits run left to right, so wrap the text in an LTR isolate when shown.
 */
export function formatBasisPoints(basisPoints: number): string {
  const sign = basisPoints < 0 ? '-' : '';
  const abs = Math.abs(basisPoints);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
}
