import { z } from 'zod';
import { CURRENCY_CODES, CURRENCY_EXPONENTS, type CurrencyCode } from './currencies.ts';

/** RFC 9562 UUID; the version is chosen by the IdGenerator (EP-005). */
export const UuidSchema = z.uuid();

export const CurrencyCodeSchema = z.enum(CURRENCY_CODES);

/** Integer minor units within the safe-integer range (ADR-001). Never a float. */
export const MinorAmountSchema = z.int();

/** A strictly positive amount; the transaction kind gives the direction. */
export const PositiveMinorAmountSchema = z.int().positive();

export const MoneySchema = z.strictObject({
  currency: CurrencyCodeSchema,
  amountMinor: MinorAmountSchema,
});

/** Positive decimal exchange rate kept as a string, e.g. "3.75" (ADR-001). */
export const DecimalRateSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'expected a decimal string such as 3.75')
  .refine((rate) => /[1-9]/.test(rate), 'rate must be greater than zero');

/** UTC instant in ISO 8601 with a Z suffix; offsets are rejected. */
export const UtcTimestampSchema = z.iso.datetime();

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** IANA time zone name such as Asia/Riyadh (ADR-005). */
export const IanaTimeZoneSchema = z.string().min(1).refine(isTimeZone, 'unknown IANA time zone');

/** Calendar date in the user's time zone, YYYY-MM-DD (ADR-005). */
export const LocalDateSchema = z.iso.date();

export type Uuid = z.infer<typeof UuidSchema>;
export type MinorAmount = z.infer<typeof MinorAmountSchema>;
export type Money = z.infer<typeof MoneySchema>;
export type DecimalRate = z.infer<typeof DecimalRateSchema>;
export type UtcTimestamp = z.infer<typeof UtcTimestampSchema>;
export type IanaTimeZone = z.infer<typeof IanaTimeZoneSchema>;
export type LocalDate = z.infer<typeof LocalDateSchema>;

/** Currency code with its ISO 4217 exponent, passed to domain money functions. */
export interface CurrencyInfo {
  code: CurrencyCode;
  exponent: number;
}

export function currencyInfo(code: CurrencyCode): CurrencyInfo {
  return { code, exponent: CURRENCY_EXPONENTS[code] };
}
