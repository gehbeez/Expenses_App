import { describe, expect, it } from 'vitest';
import { DomainError, amountAtRate, deriveTransferRate } from '../src/index.ts';

const usdToSar = { source: 2, destination: 2 };

describe('deriveTransferRate (ADR-001, EP-010)', () => {
  it('divides destination by source in major units', () => {
    const rate = (src: number, dst: number, e = usdToSar) =>
      deriveTransferRate(
        { currency: 'USD', amountMinor: src },
        { currency: 'SAR', amountMinor: dst },
        e,
      );
    expect(rate(10000, 37500)).toBe('3.75');
    expect(rate(37500, 10000)).toBe('0.266667');
    expect(rate(100, 100)).toBe('1');
  });

  it('handles different exponents (KWD 3, JPY 0)', () => {
    expect(
      deriveTransferRate(
        { currency: 'KWD', amountMinor: 1000 },
        { currency: 'SAR', amountMinor: 1220 },
        { source: 3, destination: 2 },
      ),
    ).toBe('12.2');
    expect(
      deriveTransferRate(
        { currency: 'SAR', amountMinor: 100 },
        { currency: 'JPY', amountMinor: 39 },
        { source: 2, destination: 0 },
      ),
    ).toBe('39');
  });

  it('rounds half away from zero at 6 decimals and stays exact for large amounts', () => {
    expect(
      deriveTransferRate(
        { currency: 'USD', amountMinor: 3 },
        { currency: 'SAR', amountMinor: 2 },
        usdToSar,
      ),
    ).toBe('0.666667');
    expect(
      deriveTransferRate(
        { currency: 'USD', amountMinor: 2_000_000 },
        { currency: 'SAR', amountMinor: 1 },
        usdToSar,
      ),
    ).toBe('0.000001');
    expect(
      deriveTransferRate(
        { currency: 'USD', amountMinor: Number.MAX_SAFE_INTEGER },
        { currency: 'SAR', amountMinor: Number.MAX_SAFE_INTEGER },
        usdToSar,
      ),
    ).toBe('1');
  });

  it('rejects zero results and non-positive amounts', () => {
    expect(() =>
      deriveTransferRate(
        { currency: 'USD', amountMinor: 3_000_000 },
        { currency: 'SAR', amountMinor: 1 },
        usdToSar,
      ),
    ).toThrow(DomainError);
    expect(() =>
      deriveTransferRate(
        { currency: 'USD', amountMinor: 0 },
        { currency: 'SAR', amountMinor: 1 },
        usdToSar,
      ),
    ).toThrow(DomainError);
  });
});

describe('amountAtRate (ADR-025)', () => {
  const two = { source: 2, destination: 2 };

  it('applies a rate in major units, across exponents', () => {
    expect(amountAtRate(10000, '3.75', two)).toBe(37500);
    expect(amountAtRate(10000, '3.75', { source: 2, destination: 3 })).toBe(375000);
    expect(amountAtRate(1000, '0.0245', { source: 0, destination: 2 })).toBe(2450);
  });

  it('rounds half away from zero, exactly', () => {
    expect(amountAtRate(1, '0.5', two)).toBe(1);
    expect(amountAtRate(1, '0.49', two)).toBe(0);
    expect(amountAtRate(333, '0.266667', two)).toBe(89);
  });

  it('matches the rate worked out from the same amounts', () => {
    const rate = deriveTransferRate(
      { currency: 'SAR', amountMinor: 3750 },
      { currency: 'USD', amountMinor: 1000 },
      two,
    );
    expect(amountAtRate(3750, rate, two)).toBe(1000);
  });

  it('rejects an amount past the safe range', () => {
    expect(() => amountAtRate(Number.MAX_SAFE_INTEGER, '2', two)).toThrow(DomainError);
  });
});
