import { z } from 'zod';
import { UtcTimestampSchema, UuidSchema } from './primitives.ts';

/**
 * Metadata every write command carries (blueprint §31): a stable idempotency key so a
 * retried command applies once, the actor and device, and the version it was based on.
 */
export const commandEnvelope = {
  idempotencyKey: UuidSchema,
  actorId: UuidSchema,
  deviceId: UuidSchema,
  issuedAt: UtcTimestampSchema,
  expectedVersion: z.int().nonnegative().optional(),
};

/** Builds a command schema; concrete commands are defined with their use cases. */
export function commandSchema<const Type extends string, Payload extends z.ZodType>(
  type: Type,
  payload: Payload,
) {
  return z.strictObject({ ...commandEnvelope, type: z.literal(type), payload });
}

export type CommandEnvelope = z.infer<z.ZodObject<typeof commandEnvelope>>;
