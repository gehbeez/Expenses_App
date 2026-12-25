import { z } from 'zod';
import { UtcTimestampSchema, UuidSchema } from '../primitives.ts';

/**
 * Sign-in email (EP-020, E1). Trimmed and lower-cased; a light shape check only, since the
 * one-time code proves the address.
 */
export const CloudEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);

/** The 6-digit one-time code from the sign-in email (E1). */
export const OtpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/);

/**
 * This device's link between its local profile and a cloud account (EP-020, E2). Kept in the
 * profile's database, never in backups or exports (E5). Signing out keeps it (E3).
 */
export const CloudLinkSchema = z.strictObject({
  userId: UuidSchema,
  email: CloudEmailSchema,
  profileId: UuidSchema,
  linkedAt: UtcTimestampSchema,
  /**
   * True after adopting the account's profile (case C or D) until sync brings its data
   * (EP-021). Category creation waits meanwhile, so no duplicate of a cloud category is made.
   */
  awaitingData: z.boolean(),
});

export type CloudLink = z.infer<typeof CloudLinkSchema>;

/** Why a cloud account request failed, as the adapter reports it (EP-020). */
export type CloudProblem =
  /** No connection, or the server did not answer. */
  | 'network'
  /** Wrong or expired one-time code. */
  | 'invalidCode'
  /** Too many codes or attempts; try again later. */
  | 'rateLimited'
  /** No session, or it was revoked. */
  | 'notSignedIn'
  /** EP-023 (D6): an admin suspended the account; sign-in and sync are refused. */
  | 'suspended'
  /** EP-023 (D9): an admin account, which cannot link a profile or sync. */
  | 'adminAccount'
  | 'unknown';

export class CloudFailure extends Error {
  constructor(
    readonly problem: CloudProblem,
    message: string = problem,
  ) {
    super(`cloud: ${message}`);
    this.name = 'CloudFailure';
  }
}
