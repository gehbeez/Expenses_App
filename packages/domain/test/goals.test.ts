import { describe, expect, it } from 'vitest';
import {
  canTakeBack,
  goalProgress,
  monthlyNeed,
  setAsideTotal,
  walletsSaved,
} from '../src/goals.ts';

// EP-095 (ADR-041): goal figures. Amounts are minor units; nothing here posts.
describe('goalProgress', () => {
  it('counts the percent down and what is left', () => {
    expect(goalProgress(300_000, 500_000)).toEqual({
      savedMinor: 300_000,
      targetMinor: 500_000,
      percent: 60,
      leftMinor: 200_000,
      reached: false,
    });
    expect(goalProgress(1, 3).percent).toBe(33);
    expect(goalProgress(2, 3).percent).toBe(66);
  });

  it('is reached at the target and keeps counting past it', () => {
    expect(goalProgress(500, 500)).toMatchObject({ percent: 100, leftMinor: 0, reached: true });
    expect(goalProgress(750, 500)).toMatchObject({ percent: 150, leftMinor: 0, reached: true });
  });

  it('shows a total below zero as 0% with its amount; what is left stays the target', () => {
    expect(goalProgress(-2_000, 10_000)).toEqual({
      savedMinor: -2_000,
      targetMinor: 10_000,
      percent: 0,
      leftMinor: 10_000,
      reached: false,
    });
  });

  it('works near the largest safe amounts without losing digits', () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(goalProgress(max, max)).toMatchObject({ percent: 100, reached: true });
    expect(goalProgress(max - 1, max).percent).toBe(99);
    expect(goalProgress(-max, max).leftMinor).toBe(max);
  });

  it('refuses unsafe amounts and a target that is not above zero', () => {
    expect(() => goalProgress(0.5, 10)).toThrow(/safe integers/);
    expect(() => goalProgress(1, 0)).toThrow(/above zero/);
  });
});

describe('walletsSaved and the set-aside total', () => {
  it('adds the wallet balances, a negative one included', () => {
    expect(walletsSaved([10_000, -2_500, 0])).toBe(7_500);
    expect(walletsSaved([])).toBe(0);
  });

  it('sums entries and never shows below zero (D5)', () => {
    expect(setAsideTotal([{ amountMinor: 5_000 }, { amountMinor: -2_000 }])).toBe(3_000);
    expect(setAsideTotal([])).toBe(0);
    expect(setAsideTotal([{ amountMinor: -1 }])).toBe(0);
  });

  it('lets a take-back go down to zero, not below', () => {
    const entries = [{ amountMinor: 5_000 }];
    expect(canTakeBack(entries, -5_000)).toBe(true);
    expect(canTakeBack(entries, -5_001)).toBe(false);
    expect(canTakeBack([], 100)).toBe(true);
  });

  it('refuses a sum outside the safe range', () => {
    expect(() =>
      setAsideTotal([{ amountMinor: Number.MAX_SAFE_INTEGER }, { amountMinor: 1 }]),
    ).toThrow();
  });
});

describe('monthlyNeed (D6)', () => {
  const progress = goalProgress(0, 1_000);

  it('divides what is left by the months left, this month included, rounding up', () => {
    // November and December: 2 months; 1,000 / 2.
    expect(monthlyNeed(progress, '2026-11-19', '2026-12-01')).toEqual({
      kind: 'perMonth',
      amountMinor: 500,
      months: 2,
    });
    // November to January: 3 months; 1,000 / 3 = 333.33, rounded up to 334.
    expect(monthlyNeed(progress, '2026-11-30', '2027-01-01')).toEqual({
      kind: 'perMonth',
      amountMinor: 334,
      months: 3,
    });
  });

  it('asks for everything left when the date is in this month, today included', () => {
    expect(monthlyNeed(progress, '2026-11-19', '2026-11-19')).toEqual({
      kind: 'perMonth',
      amountMinor: 1_000,
      months: 1,
    });
  });

  it('says passed after the date, reached once reached, and none without a date', () => {
    expect(monthlyNeed(progress, '2026-11-20', '2026-11-19')).toEqual({ kind: 'passed' });
    expect(monthlyNeed(goalProgress(1_000, 1_000), '2026-11-20', '2026-11-19')).toEqual({
      kind: 'reached',
    });
    expect(monthlyNeed(progress, '2026-11-19', null)).toEqual({ kind: 'none' });
  });

  it('rounds up by the minor unit whatever the currency scale (SAR, KWD, JPY)', () => {
    // 10.00 SAR over 3 months: 3.34. 10.000 KWD: 3.334. 10 JPY: 4.
    expect(monthlyNeed(goalProgress(0, 1_000), '2026-01-15', '2026-03-31')).toMatchObject({
      amountMinor: 334,
    });
    expect(monthlyNeed(goalProgress(0, 10_000), '2026-01-15', '2026-03-31')).toMatchObject({
      amountMinor: 3_334,
    });
    expect(monthlyNeed(goalProgress(0, 10), '2026-01-15', '2026-03-31')).toMatchObject({
      amountMinor: 4,
    });
  });

  it('uses what is left after progress, and keeps large amounts exact', () => {
    expect(monthlyNeed(goalProgress(400, 1_000), '2026-11-01', '2026-12-31')).toMatchObject({
      amountMinor: 300,
    });
    const max = Number.MAX_SAFE_INTEGER;
    expect(monthlyNeed(goalProgress(0, max), '2026-11-01', '2026-11-30')).toMatchObject({
      amountMinor: max,
    });
  });
});
