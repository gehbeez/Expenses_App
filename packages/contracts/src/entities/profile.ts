import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, IanaTimeZoneSchema } from '../primitives.ts';

/** Interface languages; English is the default (ADR-011). */
export const LocaleSchema = z.enum(['en', 'ar']);

export const ProfileSchema = z.strictObject({
  ...recordMeta,
  locale: LocaleSchema,
  baseCurrency: CurrencyCodeSchema,
  /** Defaults to the device time zone (ADR-005). */
  timeZone: IanaTimeZoneSchema,
});

export type Locale = z.infer<typeof LocaleSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
