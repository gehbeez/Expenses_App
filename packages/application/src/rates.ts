// EP-030 manual exchange rates (ADR-001, ADR-038): the S16 rate table and the S06 combined
// estimate. Display only, apart from rates a user copies into a transfer, which keep their own.
import {
  CURRENCY_CODES,
  DecimalRateSchema,
  currencyInfo,
  type CurrencyCode,
  type ExchangeRate,
  type Uuid,
} from '@expense-planner/contracts';
import {
  DomainError,
  combinedEstimate,
  localDateOf,
  type CombinedEstimate,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';

export type RateField = 'currency' | 'rate';
export type RateProblem = RateField | 'conflict' | 'notFound' | 'upgradeRequired';

export class RateError extends Error {
  constructor(
    readonly problem: RateProblem,
    message: string,
  ) {
    super(message);
    this.name = 'RateError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new RateError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new RateError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new RateError('notFound', String(error));
    throw error;
  }
}

/** The rates screen: rates against the base currency first, then any others kept from before. */
export interface RatesView {
  baseCurrency: CurrencyCode;
  /** Rates quoted in the base currency, used by estimates. */
  rates: ExchangeRate[];
  /** Rates quoted in an earlier base currency (D1): kept, not used for estimates. */
  otherRates: ExchangeRate[];
  /** Currencies of the profile's wallets with no rate to the base currency. */
  missing: CurrencyCode[];
  /** Currencies a new rate can be set for: every known currency except the base. */
  choices: CurrencyCode[];
}

export async function ratesView(open: OpenProfile): Promise<RatesView> {
  const { session } = open;
  const profile = (await session.profiles.get()) ?? open.profile;
  const base = profile.baseCurrency;
  const [rates, wallets] = await Promise.all([
    session.rates.list(),
    session.wallets.list({ includeArchived: true }),
  ]);
  const quoted = rates.filter((r) => r.quoteCurrency === base);
  const held = [...new Set(wallets.filter((w) => w.deletedAt === null).map((w) => w.currency))];
  return {
    baseCurrency: base,
    rates: quoted,
    otherRates: rates.filter((r) => r.quoteCurrency !== base),
    missing: held
      .filter((c) => c !== base && !quoted.some((r) => r.currency === c))
      .sort((a, b) => a.localeCompare(b)),
    choices: CURRENCY_CODES.filter((c) => c !== base),
  };
}

/** The rate form: "1 <currency> = <rate> <base currency>". */
export interface RateForm {
  currency: string;
  rate: string;
}

/**
 * Sets the rate of one currency against the base currency, dated today in the profile's zone.
 * `expectedVersion` is the version shown, or null for a currency with no rate yet.
 */
export async function saveExchangeRate(
  deps: AppDeps,
  open: OpenProfile,
  form: RateForm,
  expectedVersion: number | null,
): Promise<ExchangeRate> {
  const profile = (await open.session.profiles.get()) ?? open.profile;
  const currency = CURRENCY_CODES.find((c) => c === form.currency.trim().toUpperCase());
  if (currency === undefined || currency === profile.baseCurrency) {
    throw new RateError('currency', `invalid currency ${form.currency}`);
  }
  const rate = DecimalRateSchema.safeParse(form.rate.trim());
  if (!rate.success || !/^\d{1,9}(\.\d{1,6})?$/.test(rate.data)) {
    throw new RateError('rate', `invalid rate ${form.rate}`);
  }
  const saved = await guarded(() =>
    open.session.rates.set(
      {
        currency,
        quoteCurrency: profile.baseCurrency,
        rate: normalizeRate(rate.data),
        setOn: localDateOf(deps.clock.now(), profile.timeZone),
      },
      expectedVersion,
    ),
  );
  deps.events.emit(['rates']);
  return saved;
}

/** "03.750" is kept as "3.75": the same value, written once. */
function normalizeRate(rate: string): string {
  const [whole = '0', fraction = ''] = rate.split('.');
  const w = whole.replace(/^0+(?=\d)/, '');
  const f = fraction.replace(/0+$/, '');
  return f === '' ? w : `${w}.${f}`;
}

export async function deleteExchangeRate(
  deps: AppDeps,
  open: OpenProfile,
  id: Uuid,
  expectedVersion: number,
): Promise<void> {
  await guarded(() => open.session.rates.delete(id, expectedVersion));
  deps.events.emit(['rates']);
}

/**
 * S06's combined estimate (EP-030, D3): the per-currency totals in the base currency at the
 * user's rates, labelled as an estimate. No figure without a rate for every currency.
 */
export async function walletsEstimate(
  open: OpenProfile,
  totals: readonly { currency: CurrencyCode; amountMinor: number }[],
): Promise<CombinedEstimate> {
  const profile = (await open.session.profiles.get()) ?? open.profile;
  const rates = await open.session.rates.list();
  try {
    return combinedEstimate(
      totals,
      profile.baseCurrency,
      rates,
      (code) => currencyInfo(code).exponent,
    );
  } catch (error) {
    // Too large to add up as a safe integer: show no estimate rather than a wrong one.
    if (error instanceof DomainError) return { status: 'notNeeded' };
    throw error;
  }
}
