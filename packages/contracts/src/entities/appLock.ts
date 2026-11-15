import { z } from 'zod';
import { UtcTimestampSchema } from '../primitives.ts';

/**
 * App lock (EP-029): a device setting kept in the app registry with the theme, never in a
 * profile database, a backup, an export or sync. The PIN is kept only as a salted PBKDF2-SHA256
 * hash (D11).
 */

/** How long the app may be away before it locks on return; 0 locks at once. */
export const LOCK_AFTER_SECONDS = [0, 60, 300, 900] as const;
export const LockAfterSecondsSchema = z.literal([...LOCK_AFTER_SECONDS]);
export type LockAfterSeconds = (typeof LOCK_AFTER_SECONDS)[number];

/** A PIN of 4 to 8 digits (D11). */
export const PinSchema = z.string().regex(/^[0-9]{4,8}$/);

const HexSchema = z.string().regex(/^(?:[0-9a-f]{2})+$/);

export const AppLockSchema = z.strictObject({
  format: z.literal(1),
  /** PBKDF2-SHA256 of the PIN (UTF-8), 32 bytes, hex. */
  hash: HexSchema,
  salt: HexSchema,
  iterations: z.int().min(10_000).max(5_000_000),
  /** Android only: fingerprint or face unlock as well as the PIN (D12). */
  biometrics: z.boolean(),
  lockAfterSeconds: LockAfterSecondsSchema,
  /** Wrong PINs since the last unlock; kept so a restart does not reset the wait. */
  failures: z.int().min(0),
  /** No PIN is checked before this time (after 5 wrong tries). */
  waitUntil: UtcTimestampSchema.nullable(),
});
export type AppLock = z.infer<typeof AppLockSchema>;
