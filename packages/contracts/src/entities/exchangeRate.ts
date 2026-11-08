import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, DecimalRateSchema, LocalDateSchema } from '../primitives.ts';

export const EXCHANGE_RATE_SCHEMA_VERSION = 1;

/** Where a rate came from. Only the user enters rates; fetching them is a non-goal (AGENTS.md). */
export const RateSourceSchema = z.enum(['manual']);

/**
 * A manual exchange rate (EP-030, ADR-038): one `currency` unit is worth `rate` units of
 * `quoteCurrency`, as set by the user on `setOn`. One live rate per currency pair; its id is
 * derived from the pair, so two devices never create two. Used only for labelled estimates and to
 * fill a transfer form: a saved transfer keeps its own rate, which never changes with this table.
 */
export const ExchangeRateSchema = z.strictObject({
  ...recordMeta,
  currency: CurrencyCodeSchema,
  quoteCurrency: CurrencyCodeSchema,
  rate: DecimalRateSchema,
  setOn: LocalDateSchema,
  source: RateSourceSchema,
});

export type ExchangeRate = z.infer<typeof ExchangeRateSchema>;
export type RateSource = z.infer<typeof RateSourceSchema>;
