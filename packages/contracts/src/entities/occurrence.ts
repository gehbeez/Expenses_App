import { IanaTimeZoneSchema, LocalDateSchema, UtcTimestampSchema } from '../primitives.ts';

/**
 * When a financial event happened (ADR-005): the UTC instant, the IANA zone it was
 * entered in, and the local calendar date used for periods and budgets.
 */
export const occurrence = {
  occurredAt: UtcTimestampSchema,
  occurredTz: IanaTimeZoneSchema,
  occurredLocalDate: LocalDateSchema,
};
