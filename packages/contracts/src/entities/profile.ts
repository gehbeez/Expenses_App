import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, IanaTimeZoneSchema } from '../primitives.ts';

/** Interface languages; English is the default (ADR-011). */
export const LocaleSchema = z.enum(['en', 'ar']);

/** Theme choice on this device (ADR-012, EP-024): follow the device, or always light or dark. */
export const ThemeChoiceSchema = z.enum(['system', 'light', 'dark']);
export type ThemeChoice = z.infer<typeof ThemeChoiceSchema>;

/** Optional display name from onboarding (S01): 1-80 characters after trimming. */
export const ProfileNameSchema = z.string().trim().min(1).max(80);

/** Profile records are schema version 2 from EP-008 (optional name added). */
export const PROFILE_SCHEMA_VERSION = 2;

export const ProfileSchema = z.strictObject({
  ...recordMeta,
  name: ProfileNameSchema.nullable(),
  locale: LocaleSchema,
  baseCurrency: CurrencyCodeSchema,
  /** Defaults to the device time zone (ADR-005). */
  timeZone: IanaTimeZoneSchema,
});

export type Locale = z.infer<typeof LocaleSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
