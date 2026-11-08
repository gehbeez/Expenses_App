// Manual exchange rates (EP-030, ADR-001, ADR-038): pair lookup, inverse rates and labelled
// combined estimates. Display only: nothing here changes a stored amount or a saved transfer rate.
import type {
  CurrencyCode,
  DecimalRate,
  ExchangeRate,
  LocalDate,
  Money,
  Uuid,
} from '@expense-planner/contracts';
import { amountAtRate, checkedAdd } from './money.ts';
import { uuidV5 } from './uuidV5.ts';

const RATE_DECIMALS = 6;

/** Namespace of exchange rate ids. Never change it: every stored rate id derives from it. */
const EXCHANGE_RATE_NAMESPACE = '3166dcab-2c4c-46ca-a63e-cb106da01730';

/** One live rate per owner and pair (ADR-038): the same pair always gives the same id. */
export function exchangeRateId(
  ownerId: Uuid,
  currency: CurrencyCode,
  quoteCurrency: CurrencyCode,
): Uuid {
  return uuidV5(EXCHANGE_RATE_NAMESPACE, `${ownerId}|${currency}|${quoteCurrency}`);
}

export type RateQuote = Pick<ExchangeRate, 'currency' | 'quoteCurrency' | 'rate' | 'setOn'>;

/** A rate from `from` to `to`: `to` major units per one `from` major unit, as transfers mean it. */
export interface PairRate {
  rate: DecimalRate;
  setOn: LocalDate;
  /** True when the table holds the opposite direction and this rate is its inverse. */
  inverted: boolean;
}

/**
 * 1 / rate, rounded half away from zero to 6 decimal places (the transfer rate precision).
 * Null when the inverse rounds to zero.
 */
export function invertRate(rate: DecimalRate): DecimalRate | null {
  const [whole = '0', fraction = ''] = rate.split('.');
  const units = BigInt(whole + fraction);
  if (units === 0n) return null;
  // 1 / (units / 10^f) = 10^f / units, scaled by 10^6 and rounded half away from zero.
  const numerator = 10n ** BigInt(fraction.length + RATE_DECIMALS);
  let scaled = numerator / units;
  if ((numerator % units) * 2n >= units) scaled += 1n;
  if (scaled === 0n) return null;
  const digits = scaled.toString().padStart(RATE_DECIMALS + 1, '0');
  const fractionDigits = digits.slice(-RATE_DECIMALS).replace(/0+$/, '');
  const wholeDigits = digits.slice(0, -RATE_DECIMALS);
  return fractionDigits === '' ? wholeDigits : `${wholeDigits}.${fractionDigits}`;
}

/**
 * The rate from `from` to `to` in the table: the direct pair first, then the inverse of the
 * opposite pair. Null for the same currency or when neither direction has a rate. Rates are
 * never inferred through a third currency (ADR-001).
 */
export function rateFor(
  rates: readonly RateQuote[],
  from: CurrencyCode,
  to: CurrencyCode,
): PairRate | null {
  if (from === to) return null;
  const direct = rates.find((r) => r.currency === from && r.quoteCurrency === to);
  if (direct) return { rate: direct.rate, setOn: direct.setOn, inverted: false };
  const opposite = rates.find((r) => r.currency === to && r.quoteCurrency === from);
  if (!opposite) return null;
  const inverse = invertRate(opposite.rate);
  return inverse === null ? null : { rate: inverse, setOn: opposite.setOn, inverted: true };
}

/** `amountMinor` of one currency at a rate, rounded half away from zero; negatives mirror. */
export function convertAtRate(
  amountMinor: number,
  rate: DecimalRate,
  exponents: { source: number; destination: number },
): number {
  const converted = amountAtRate(Math.abs(amountMinor), rate, exponents);
  return amountMinor < 0 ? -converted : converted;
}

export interface EstimateLine {
  currency: CurrencyCode;
  rate: DecimalRate;
  setOn: LocalDate;
}

export type CombinedEstimate =
  | {
      status: 'estimate';
      total: Money;
      /** The rate used for each currency other than the base, in the order of `totals`. */
      rates: EstimateLine[];
    }
  /** Some currency has no rate to the base: no combined figure is shown (ADR-001). */
  | { status: 'missingRates'; missing: CurrencyCode[] }
  /** Every total is already in the base currency: nothing to estimate. */
  | { status: 'notNeeded' };

/**
 * A combined total of per-currency totals in the base currency, at the user's manual rates
 * (ADR-001: report-time rates, labelled as estimates). Each currency is converted once, after it
 * is summed, then the converted amounts are added.
 */
export function combinedEstimate(
  totals: readonly Money[],
  base: CurrencyCode,
  rates: readonly RateQuote[],
  exponentOf: (currency: CurrencyCode) => number,
): CombinedEstimate {
  if (totals.every((t) => t.currency === base)) return { status: 'notNeeded' };
  const missing: CurrencyCode[] = [];
  const lines: EstimateLine[] = [];
  let sum = 0;
  for (const total of totals) {
    if (total.currency === base) {
      sum = checkedAdd(sum, total.amountMinor);
      continue;
    }
    const pair = rateFor(rates, total.currency, base);
    if (pair === null) {
      if (!missing.includes(total.currency)) missing.push(total.currency);
      continue;
    }
    lines.push({ currency: total.currency, rate: pair.rate, setOn: pair.setOn });
    sum = checkedAdd(
      sum,
      convertAtRate(total.amountMinor, pair.rate, {
        source: exponentOf(total.currency),
        destination: exponentOf(base),
      }),
    );
  }
  if (missing.length > 0) return { status: 'missingRates', missing };
  return { status: 'estimate', total: { currency: base, amountMinor: sum }, rates: lines };
}
