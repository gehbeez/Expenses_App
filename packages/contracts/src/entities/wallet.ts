import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, UtcTimestampSchema } from '../primitives.ts';

/**
 * A wallet holds one currency. It has no balance or opening-balance field: the opening
 * balance is an immutable OPENING ledger entry and the balance is derived (ADR-002).
 */
export const WalletSchema = z.strictObject({
  ...recordMeta,
  name: z.string().trim().min(1),
  currency: CurrencyCodeSchema,
  archivedAt: UtcTimestampSchema.nullable(),
});

export type Wallet = z.infer<typeof WalletSchema>;
