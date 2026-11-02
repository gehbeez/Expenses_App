import { describe, expect, it } from 'vitest';
import type { CurrencyInfo } from '@expense-planner/contracts';
import {
  DomainError,
  addMoney,
  applyRate,
  checkedAdd,
  checkedMultiply,
  checkedSubtract,
  divideRoundHalfAwayFromZero,
  parseAmount,
  subtractMoney,
  sumMoney,
} from '../src/index.ts';

const SAR: CurrencyInfo = { code: 'SAR', exponent: 2 };
const KWD: CurrencyInfo = { code: 'KWD', exponent: 3 };
const JPY: CurrencyInfo = { code: 'JPY', exponent: 0 };

function codeOf(fn: () => unknown): string {
  try {
    fn();
    return 'no error';
  } catch (error) {
    return error instanceof DomainError ? error.code : 'not a DomainError';
  }
}

describe('checked arithmetic (ADR-001)', () => {
  it('works up to the safe-integer limit and refuses to lose precision', () => {
    expect(checkedAdd(Number.MAX_SAFE_INTEGER - 1, 1)).toBe(Number.MAX_SAFE_INTEGER);
    expect(codeOf(() => checkedAdd(Number.MAX_SAFE_INTEGER, 1))).toBe('AMOUNT_OVERFLOW');
    expect(codeOf(() => checkedSubtract(Number.MIN_SAFE_INTEGER, 1))).toBe('AMOUNT_OVERFLOW');
    expect(checkedMultiply(2 ** 26, 2 ** 26)).toBe(2 ** 52);
    expect(codeOf(() => checkedMultiply(2 ** 27, 2 ** 27))).toBe('AMOUNT_OVERFLOW');
  });

  it('rejects non-integer amounts', () => {
    expect(codeOf(() => checkedAdd(0.1, 0.2))).toBe('AMOUNT_OVERFLOW');
    expect(codeOf(() => checkedAdd(Number.NaN, 1))).toBe('AMOUNT_OVERFLOW');
  });

  it('rounds half away from zero in both directions', () => {
    const cases: [number, number, number][] = [
      [5, 2, 3],
      [-5, 2, -3],
      [7, 2, 4],
      [-7, 2, -4],
      [4, 3, 1],
      [-4, 3, -1],
      [1, 3, 0],
      [0, 7, 0],
    ];
    for (const [n, d, expected] of cases) {
      expect(divideRoundHalfAwayFromZero(n, d), `${n}/${d}`).toBe(expected);
    }
    expect(codeOf(() => divideRoundHalfAwayFromZero(1, 0))).toBe('VALIDATION_FAILED');
  });
});

describe('rates', () => {
  it('applies decimal-string rates exactly', () => {
    expect(applyRate(1001, '3.75')).toBe(3754);
    expect(applyRate(-1001, '3.75')).toBe(-3754);
    expect(applyRate(26667, '3.749953')).toBe(100000);
    expect(applyRate(10, '0.1')).toBe(1);
    expect(codeOf(() => applyRate(10, '1e3'))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => applyRate(10, '-1'))).toBe('VALIDATION_FAILED');
  });
});

describe('parseAmount', () => {
  it('converts user input to minor units per currency exponent', () => {
    expect(parseAmount('12.5', SAR)).toEqual({ currency: 'SAR', amountMinor: 1250 });
    expect(parseAmount('12.50', SAR)).toEqual({ currency: 'SAR', amountMinor: 1250 });
    expect(parseAmount(' 12 ', SAR)).toEqual({ currency: 'SAR', amountMinor: 1200 });
    expect(parseAmount('12.5', KWD)).toEqual({ currency: 'KWD', amountMinor: 12500 });
    expect(parseAmount('1.234', KWD)).toEqual({ currency: 'KWD', amountMinor: 1234 });
    expect(parseAmount('1234', JPY)).toEqual({ currency: 'JPY', amountMinor: 1234 });
  });

  it('rejects extra decimals instead of rounding, and malformed input', () => {
    expect(codeOf(() => parseAmount('12.5', JPY))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => parseAmount('0.005', SAR))).toBe('VALIDATION_FAILED');
    for (const bad of ['', '-5', '1,234.50', '12.', '.5', 'abc', '1e3', '١٢']) {
      expect(
        codeOf(() => parseAmount(bad, SAR)),
        bad,
      ).toBe('VALIDATION_FAILED');
    }
    expect(codeOf(() => parseAmount('99999999999999999', SAR))).toBe('AMOUNT_OVERFLOW');
  });
});

describe('money of one currency', () => {
  const a = { currency: 'SAR', amountMinor: 1250 } as const;
  const b = { currency: 'SAR', amountMinor: -250 } as const;

  it('adds, subtracts and sums', () => {
    expect(addMoney(a, b)).toEqual({ currency: 'SAR', amountMinor: 1000 });
    expect(subtractMoney(a, b)).toEqual({ currency: 'SAR', amountMinor: 1500 });
    expect(sumMoney(SAR, [a, b, a])).toEqual({ currency: 'SAR', amountMinor: 2250 });
    expect(sumMoney(SAR, [])).toEqual({ currency: 'SAR', amountMinor: 0 });
  });

  it('never mixes currencies (no implicit FX)', () => {
    const usd = { currency: 'USD', amountMinor: 100 } as const;
    expect(codeOf(() => addMoney(a, usd))).toBe('CURRENCY_MISMATCH');
    expect(codeOf(() => sumMoney(SAR, [usd]))).toBe('CURRENCY_MISMATCH');
  });
});
