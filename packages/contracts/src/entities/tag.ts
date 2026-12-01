import { z } from 'zod';
import { recordMeta } from '../meta.ts';

/** Schema version of new tags. */
export const TAG_SCHEMA_VERSION = 1;

/** A tag's name: 1 to 40 characters once trimmed (ADR-045). */
export const TagNameSchema = z.string().trim().min(1).max(40);

/**
 * A free label per profile (ADR-045, EP-039). Its id comes from the profile and its normalized
 * name (domain `tagId`), so two devices that make the same tag offline make one record; the name
 * kept is the one first typed. Tags never touch money: they reach a transaction through a
 * `tagged` record link (ADR-020).
 */
export const TagSchema = z.strictObject({
  ...recordMeta,
  name: TagNameSchema,
});

export type Tag = z.infer<typeof TagSchema>;
