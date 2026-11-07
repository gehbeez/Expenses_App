import { describe, expect, it } from 'vitest';
import { formatAmount, formatBasisPoints, toIsolatedText } from '../src/index.ts';

const LRI = '⁦';
const RLI = '⁧';
const FSI = '⁨';
const PDI = '⁩';
/** Intl separates currency and number with a no-break space. */
const NBSP = '\u00A0';
const BIDI_CONTROLS = /[؜‎‏⁦-⁩]/;

describe('formatAmount', () => {
  it('formats English amounts with the currency exponent', () => {
    expect(formatAmount({ currency: 'SAR', amountMinor: 123450 }, 'en').text).toBe(
      `SAR${NBSP}1,234.50`,
    );
    expect(formatAmount({ currency: 'KWD', amountMinor: 1234567 }, 'en').text).toBe(
      `KWD${NBSP}1,234.567`,
    );
    expect(formatAmount({ currency: 'JPY', amountMinor: 1234 }, 'en').text).toBe('¥1,234');
    expect(formatAmount({ currency: 'USD', amountMinor: 5 }, 'en').text).toBe('$0.05');
    expect(formatAmount({ currency: 'USD', amountMinor: 0 }, 'en').text).toBe('$0.00');
  });

  it('formats Arabic amounts with Western digits and the minus joined to the number', () => {
    const negative = formatAmount({ currency: 'SAR', amountMinor: -123450 }, 'ar');
    expect(negative.segments).toEqual([
      { kind: 'number', text: '-1,234.50' },
      { kind: 'literal', text: NBSP },
      { kind: 'currency', text: 'ر.س.' },
    ]);
    expect(negative.direction).toBe('rtl');
    expect(negative.negative).toBe(true);
    expect(negative.text).not.toMatch(/[٠-٩]/);
  });

  it('keeps the English minus as its own number run before the currency', () => {
    const negative = formatAmount({ currency: 'SAR', amountMinor: -123450 }, 'en');
    expect(negative.segments).toEqual([
      { kind: 'number', text: '-' },
      { kind: 'currency', text: 'SAR' },
      { kind: 'literal', text: NBSP },
      { kind: 'number', text: '1,234.50' },
    ]);
    expect(negative.direction).toBe('ltr');
  });

  it('is exact for the largest safe amount (no binary float on the way)', () => {
    const max = Number.MAX_SAFE_INTEGER; // 9007199254740991
    expect(formatAmount({ currency: 'SAR', amountMinor: max }, 'en').text).toBe(
      `SAR${NBSP}90,071,992,547,409.91`,
    );
    expect(formatAmount({ currency: 'KWD', amountMinor: -max }, 'ar').segments[0]).toEqual({
      kind: 'number',
      text: '-9,007,199,254,740.991',
    });
  });

  it('pads small fractions', () => {
    expect(formatAmount({ currency: 'KWD', amountMinor: -7 }, 'en').text).toBe(`-KWD${NBSP}0.007`);
  });

  it('rejects amounts that are not safe integers', () => {
    expect(() => formatAmount({ currency: 'SAR', amountMinor: 1.5 }, 'en')).toThrow(RangeError);
    expect(() => formatAmount({ currency: 'SAR', amountMinor: 2 ** 53 }, 'en')).toThrow(RangeError);
  });

  it('strips bidi marks from the plain text', () => {
    for (const language of ['en', 'ar'] as const) {
      expect(formatAmount({ currency: 'SAR', amountMinor: -1 }, language).text).not.toMatch(
        BIDI_CONTROLS,
      );
    }
  });
});

describe('toIsolatedText', () => {
  it('isolates the number and currency inside a run of the interface direction', () => {
    const ar = toIsolatedText(formatAmount({ currency: 'SAR', amountMinor: -123450 }, 'ar'));
    expect(ar).toBe(`${RLI}${LRI}-1,234.50${PDI}${NBSP}${FSI}ر.س.${PDI}${PDI}`);
    const en = toIsolatedText(formatAmount({ currency: 'SAR', amountMinor: 100 }, 'en'));
    expect(en).toBe(`${LRI}${FSI}SAR${PDI}${NBSP}${LRI}1.00${PDI}${PDI}`);
  });
});

describe('formatBasisPoints (EP-051)', () => {
  it('formats basis points as a percentage with two decimals', () => {
    expect(formatBasisPoints(8667)).toBe('86.67%');
    expect(formatBasisPoints(5)).toBe('0.05%');
    expect(formatBasisPoints(-2000)).toBe('-20.00%');
    expect(formatBasisPoints(0)).toBe('0.00%');
    expect(formatBasisPoints(14000)).toBe('140.00%');
  });
});
