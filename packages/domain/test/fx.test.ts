// EP-030 manual exchange rates (ADR-001, ADR-038): lookup, inverse, conversion and estimates.
import { describe, expect, it } from 'vitest';
import {
  BUDGET_THRESHOLDS,
  budgetStatus,
  combinedEstimate,
  convertAtRate,
  exchangeRateId,
  invertRate,
  periodOf,
  rateFor,
  type RateQuote,
} from '../src/index.ts';

const EXPONENTS: Record<string, number> = { SAR: 2, USD: 2, KWD: 3, JPY: 0, EUR: 2 };
const exponentOf = (code: string) => EXPONENTS[code] as number;
const OWNER = '00000000-0000-4000-8000-000000000001';

const usd: RateQuote = { currency: 'USD', quoteCurrency: 'SAR', rate: '3.75', setOn: '2026-11-03' };
const kwd: RateQuote = { currency: 'KWD', quoteCurrency: 'SAR', rate: '12.2', setOn: '2026-11-04' };
const jpy: RateQuote = {
  currency: 'JPY',
  quoteCurrency: 'SAR',
  rate: '0.025',
  setOn: '2026-11-05',
};

describe('exchangeRateId', () => {
  it('is the same for the same owner and pair, and differs otherwise', () => {
    expect(exchangeRateId(OWNER, 'USD', 'SAR')).toBe(exchangeRateId(OWNER, 'USD', 'SAR'));
    expect(exchangeRateId(OWNER, 'USD', 'SAR')).not.toBe(exchangeRateId(OWNER, 'SAR', 'USD'));
    expect(exchangeRateId(OWNER, 'USD', 'SAR')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('invertRate', () => {
  it('gives 1 / rate rounded half away from zero to 6 places', () => {
    expect(invertRate('3.75')).toBe('0.266667');
    expect(invertRate('0.25')).toBe('4');
    expect(invertRate('8')).toBe('0.125');
    expect(invertRate('3')).toBe('0.333333');
    expect(invertRate('1.5')).toBe('0.666667');
  });

  it('is null when the inverse rounds to zero', () => {
    expect(invertRate('5000000')).toBeNull(); // 0.0000002
    expect(invertRate('2000000')).toBe('0.000001'); // exactly half rounds up
  });
});

describe('rateFor', () => {
  it('finds the direct pair, else inverts the opposite one, never through a third', () => {
    expect(rateFor([usd], 'USD', 'SAR')).toEqual({
      rate: '3.75',
      setOn: '2026-11-03',
      inverted: false,
    });
    expect(rateFor([usd], 'SAR', 'USD')).toEqual({
      rate: '0.266667',
      setOn: '2026-11-03',
      inverted: true,
    });
    expect(rateFor([usd, kwd], 'USD', 'KWD')).toBeNull();
    expect(rateFor([usd], 'SAR', 'SAR')).toBeNull();
  });
});

describe('convertAtRate', () => {
  it('converts between exponents, rounding half away from zero, negatives mirrored', () => {
    // AT-07: 100 USD at 3.75 is 375 SAR.
    expect(convertAtRate(10000, '3.75', { source: 2, destination: 2 })).toBe(37500);
    expect(convertAtRate(-10000, '3.75', { source: 2, destination: 2 })).toBe(-37500);
    // 1.005 KWD at 12.2 = 12.261 SAR -> 12.26
    expect(convertAtRate(1005, '12.2', { source: 3, destination: 2 })).toBe(1226);
    // 1,001 JPY at 0.025 = 25.025 SAR -> 25.03 (half away from zero)
    expect(convertAtRate(1001, '0.025', { source: 0, destination: 2 })).toBe(2503);
    expect(convertAtRate(-1001, '0.025', { source: 0, destination: 2 })).toBe(-2503);
  });
});

describe('combinedEstimate (ADR-001: report-time manual rates, labelled)', () => {
  it('converts each currency once, then adds, and lists the rates used', () => {
    const result = combinedEstimate(
      [
        { currency: 'SAR', amountMinor: 50000 },
        { currency: 'USD', amountMinor: 10000 },
        { currency: 'KWD', amountMinor: -1005 },
        { currency: 'JPY', amountMinor: 1001 },
      ],
      'SAR',
      [usd, kwd, jpy],
      exponentOf,
    );
    expect(result).toEqual({
      status: 'estimate',
      total: { currency: 'SAR', amountMinor: 50000 + 37500 - 1226 + 2503 },
      rates: [
        { currency: 'USD', rate: '3.75', setOn: '2026-11-03' },
        { currency: 'KWD', rate: '12.2', setOn: '2026-11-04' },
        { currency: 'JPY', rate: '0.025', setOn: '2026-11-05' },
      ],
    });
  });

  it('shows no figure while any currency has no rate', () => {
    expect(
      combinedEstimate(
        [
          { currency: 'SAR', amountMinor: 1 },
          { currency: 'USD', amountMinor: 1 },
          { currency: 'EUR', amountMinor: 1 },
        ],
        'SAR',
        [usd],
        exponentOf,
      ),
    ).toEqual({ status: 'missingRates', missing: ['EUR'] });
  });

  it('needs nothing when every total is in the base currency', () => {
    expect(combinedEstimate([{ currency: 'SAR', amountMinor: 5 }], 'SAR', [], exponentOf)).toEqual({
      status: 'notNeeded',
    });
    expect(combinedEstimate([], 'SAR', [], exponentOf)).toEqual({ status: 'notNeeded' });
  });

  it('uses the inverse of a rate quoted the other way', () => {
    const sarInUsd: RateQuote = {
      currency: 'SAR',
      quoteCurrency: 'USD',
      rate: '0.25',
      setOn: '2026-11-01',
    };
    expect(
      combinedEstimate([{ currency: 'SAR', amountMinor: 1000 }], 'USD', [sarInUsd], exponentOf),
    ).toEqual({
      status: 'estimate',
      total: { currency: 'USD', amountMinor: 250 },
      rates: [{ currency: 'SAR', rate: '0.25', setOn: '2026-11-01' }],
    });
  });
});

describe('week start (EP-024, D5)', () => {
  // 2026-11-08 is a Sunday.
  it('starts "this week" on Sunday by default, or on Saturday or Monday', () => {
    expect(periodOf('week', '2026-11-08')).toEqual({ from: '2026-11-08', to: '2026-11-14' });
    expect(periodOf('week', '2026-11-08', 6)).toEqual({ from: '2026-11-07', to: '2026-11-13' });
    expect(periodOf('week', '2026-11-08', 1)).toEqual({ from: '2026-11-02', to: '2026-11-08' });
    expect(periodOf('week', '2026-11-07', 6)).toEqual({ from: '2026-11-07', to: '2026-11-13' });
    expect(periodOf('week', '2026-11-09', 1)).toEqual({ from: '2026-11-09', to: '2026-11-15' });
  });
});

describe('budget thresholds (EP-024, D4)', () => {
  it('uses the chosen approaching threshold; exceeded stays at 100%', () => {
    const at60 = { ...BUDGET_THRESHOLDS, warnBp: 6000 };
    expect(budgetStatus(5999, at60)).toBe('onTrack');
    expect(budgetStatus(6000, at60)).toBe('approaching');
    expect(budgetStatus(7999)).toBe('onTrack');
    expect(budgetStatus(8000)).toBe('approaching');
    expect(budgetStatus(10000, at60)).toBe('exceeded');
  });
});
