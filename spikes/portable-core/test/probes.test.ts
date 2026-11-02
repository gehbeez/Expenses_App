import { describe, expect, it } from 'vitest';
import {
  applyRate,
  checkedAdd,
  checkedMul,
  divRoundHalfAwayFromZero,
  parseDecimal,
} from '../src/money.js';
import { runProbes, showInvisible } from '../src/probes.js';

describe('spike money helpers (ADR-001)', () => {
  it('adds up to the safe-integer limit and rejects overflow', () => {
    expect(checkedAdd(Number.MAX_SAFE_INTEGER - 1, 1)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => checkedAdd(Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError);
    expect(checkedMul(2 ** 26, 2 ** 26)).toBe(2 ** 52);
    expect(() => checkedMul(2 ** 27, 2 ** 27)).toThrow(RangeError);
  });

  it('rejects non-integer amounts instead of using binary floating point', () => {
    expect(() => checkedAdd(0.1, 0.2)).toThrow(RangeError);
    expect(() => checkedAdd(Number.NaN, 1)).toThrow(RangeError);
  });

  it('rounds half away from zero in both directions', () => {
    expect(divRoundHalfAwayFromZero(5, 2)).toBe(3);
    expect(divRoundHalfAwayFromZero(-5, 2)).toBe(-3);
    expect(divRoundHalfAwayFromZero(4, 3)).toBe(1);
    expect(divRoundHalfAwayFromZero(-4, 3)).toBe(-1);
    expect(divRoundHalfAwayFromZero(0, 7)).toBe(0);
    expect(() => divRoundHalfAwayFromZero(1, 0)).toThrow(RangeError);
  });

  it('applies decimal-string rates without float error', () => {
    expect(parseDecimal('3.75')).toEqual({ units: 375, scale: 2 });
    expect(applyRate(1001, '3.75')).toBe(3754);
    expect(applyRate(-1001, '3.75')).toBe(-3754);
    expect(applyRate(10, '0.1')).toBe(1);
    expect(() => parseDecimal('-1')).toThrow(RangeError);
    expect(() => parseDecimal('1e3')).toThrow(RangeError);
  });
});

describe('runtime probes on Node', () => {
  it('passes every invariant', () => {
    const report = runProbes();
    const failures = report.results.filter((r) => !r.ok);
    expect(failures).toEqual([]);
    expect(report.runtime).toMatch(/^node /);
  });

  it('makes invisible bidi characters visible', () => {
    expect(showInvisible('\u200F١٬٢٣٤\u00A0ر.س.')).toBe('\\u200F١٬٢٣٤\\u00A0ر.س.');
  });
});
