import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { UuidSchema } from '../primitives.ts';

/** Schema version of the household record. */
export const HOUSEHOLD_SCHEMA_VERSION = 1;

/**
 * The profile's household (EP-040, Batch 11 D2 and option A, 2026-12-12): one record per profile,
 * its id derived from the profile's. It holds which person is "This is me", so person records keep
 * their shape and older apps keep reading and editing them. Never creates a person by itself.
 */
export const HouseholdSchema = z.strictObject({
  ...recordMeta,
  selfPersonId: UuidSchema.nullable(),
});

export type Household = z.infer<typeof HouseholdSchema>;
