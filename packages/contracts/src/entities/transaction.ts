import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, PositiveMinorAmountSchema, UuidSchema } from '../primitives.ts';
import { occurrence } from './occurrence.ts';

export const TransactionKindSchema = z.enum(['income', 'expense']);
export const TransactionStatusSchema = z.enum(['posted', 'void']);

/**
 * An income or expense in its wallet's currency (ADR-001). The amount is positive; the
 * kind gives the direction. Edits and voids post REVERSAL ledger entries (ADR-002).
 */
export const TransactionSchema = z.strictObject({
  ...recordMeta,
  ...occurrence,
  kind: TransactionKindSchema,
  walletId: UuidSchema,
  categoryId: UuidSchema.nullable(),
  amountMinor: PositiveMinorAmountSchema,
  currency: CurrencyCodeSchema,
  note: z.string().nullable(),
  /** false = "exclude from balance": no wallet delta, still reportable (ADR-002). */
  affectsBalance: z.boolean(),
  inReports: z.boolean(),
  status: TransactionStatusSchema,
  /** Set when this expense is the fee of a transfer (ADR-003). */
  transferId: UuidSchema.nullable(),
});

export type TransactionKind = z.infer<typeof TransactionKindSchema>;
export type TransactionStatus = z.infer<typeof TransactionStatusSchema>;
export type Transaction = z.infer<typeof TransactionSchema>;
