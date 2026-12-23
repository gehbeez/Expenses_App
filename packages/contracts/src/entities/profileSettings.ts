import { z } from 'zod';
import { recordMeta } from '../meta.ts';

/** Schema version of new profile settings records (EP-103). */
export const PROFILE_SETTINGS_SCHEMA_VERSION = 1;

/**
 * The profile settings that sync between devices (EP-103; Release 2 plan, D8): start of week,
 * the budget warning, balance-excluded entries and Hijri dates. One record per profile, with an
 * id derived from it. Language, theme and the app lock stay on each device, and the base currency
 * stays on the profile. A field left null was never changed on a device that syncs, so each
 * device keeps its own value for it. Display and report options only: nothing here posts.
 */
export const ProfileSettingsSchema = z.strictObject({
  ...recordMeta,
  /** Start of week: 6 Saturday, 0 Sunday, 1 Monday (Batch 4, D5). */
  weekStart: z.union([z.literal(6), z.literal(0), z.literal(1)]).nullable(),
  /** The budget "approaching" threshold, 50% to 95% in steps of 5 (Batch 4, D4). */
  approachingPercent: z
    .int()
    .min(50)
    .max(95)
    .refine((v) => v % 5 === 0, { message: 'a step of 5' })
    .nullable(),
  /** Whether reports count balance-excluded entries (ADR-002 reporting rule). */
  includeBalanceExcluded: z.boolean().nullable(),
  /** EP-096: Hijri dates beside Gregorian ones. */
  hijri: z.boolean().nullable(),
});

export type ProfileSettings = z.infer<typeof ProfileSettingsSchema>;
