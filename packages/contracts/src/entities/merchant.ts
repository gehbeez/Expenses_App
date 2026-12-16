import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { NoteSchema } from './transaction.ts';

/** Schema version of new merchants. */
export const MERCHANT_SCHEMA_VERSION = 1;

/** A merchant's name: 1 to 80 characters once trimmed (ADR-053). */
export const MerchantNameSchema = z.string().trim().min(1).max(80);

/**
 * A shop or business (ADR-020, ADR-053, EP-045). Its id comes from the profile and its normalized
 * name (domain `merchantId`), so two devices that make the same merchant offline make one record.
 * Nothing here touches money: an income or expense is at a merchant through an `atMerchant`
 * record link, and its spending is a view over those records.
 */
export const MerchantSchema = z.strictObject({
  ...recordMeta,
  name: MerchantNameSchema,
  note: NoteSchema,
  /** The user's rating, 1 to 5 (ADR-053, M8); never affects money. */
  rating: z.number().int().min(1).max(5).nullable(),
});

export type Merchant = z.infer<typeof MerchantSchema>;
