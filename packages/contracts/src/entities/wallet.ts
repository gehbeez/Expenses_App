import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, UtcTimestampSchema } from '../primitives.ts';

/** S07 wallet types. */
export const WalletTypeSchema = z.enum(['cash', 'bank', 'credit', 'other']);

/**
 * A wallet holds one currency, fixed at creation (S07). It has no balance or opening-balance
 * field: the opening balance is an immutable OPENING ledger entry and the balance is derived
 * (ADR-002). Deleting tombstones it and drops it from totals (DECISIONS.md, EP-007).
 */
export const WalletSchema = z.strictObject({
  ...recordMeta,
  name: z.string().trim().min(1).max(80),
  currency: CurrencyCodeSchema,
  type: WalletTypeSchema,
  icon: z.string().min(1).nullable(),
  /** Position in the wallet list (FR-001 reorder). */
  sortOrder: z.int().nonnegative(),
  archivedAt: UtcTimestampSchema.nullable(),
  /**
   * ADR-026, EP-051: an `other` wallet counts as available cash. Optional and additive under
   * ADR-018 (absent means false); credit wallets ignore it. Never changes a balance.
   */
  includeInAvailableCash: z.boolean().optional(),
  /** ADR-026, EP-051: funds exist but are not available. Absent means false. */
  isRestricted: z.boolean().optional(),
});

export type WalletType = z.infer<typeof WalletTypeSchema>;
export type Wallet = z.infer<typeof WalletSchema>;
