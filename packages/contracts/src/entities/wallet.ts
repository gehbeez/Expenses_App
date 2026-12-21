import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, UtcTimestampSchema } from '../primitives.ts';
import { InvestmentPeriodSchema } from './holding.ts';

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
  /**
   * EP-043 (ADR-031): investment tracking periods, oldest first; the wallet is an investment
   * wallet while the last one has no end. Absent means never tracked. Bank and other wallets only
   * (Q5). Starting or ending a period posts nothing and changes no balance (Q2).
   */
  investmentPeriods: z.array(InvestmentPeriodSchema).max(100).optional(),
});

/** EP-043: a wallet with investment tracking is version 3, so an older app holds it (ADR-051). */
export const INVESTMENT_WALLET_SCHEMA_VERSION = 3;

/** Whether a wallet is an investment wallet now: its last tracking period is open (ADR-031). */
export function isInvestmentWallet(w: {
  investmentPeriods?: readonly { endedAt: string | null }[] | undefined;
}): boolean {
  const periods = w.investmentPeriods ?? [];
  return periods.length > 0 && periods[periods.length - 1]!.endedAt === null;
}

export type WalletType = z.infer<typeof WalletTypeSchema>;
export type Wallet = z.infer<typeof WalletSchema>;
