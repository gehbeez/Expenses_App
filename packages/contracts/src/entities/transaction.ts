import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, PositiveMinorAmountSchema, UuidSchema } from '../primitives.ts';
import { occurrence } from './occurrence.ts';

export const TransactionKindSchema = z.enum(['income', 'expense']);
export const TransactionStatusSchema = z.enum(['posted', 'void']);

/** FR-003: optional expense priority. Income never has one (enforced by the ledger). */
export const PrioritySchema = z.enum(['essential', 'normal', 'discretionary']);

/** S04: notes are optional and at most 2,000 characters. */
export const NoteSchema = z.string().max(2000).nullable();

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
  note: NoteSchema,
  /** Expenses only; null when not set (FR-003, EP-010). */
  priority: PrioritySchema.nullable(),
  /** false = "exclude from balance": no wallet delta, still reportable (ADR-002). */
  affectsBalance: z.boolean(),
  inReports: z.boolean(),
  status: TransactionStatusSchema,
  /** Set when this expense is the fee of a transfer (ADR-003). */
  transferId: UuidSchema.nullable(),
});

export type TransactionKind = z.infer<typeof TransactionKindSchema>;
export type Priority = z.infer<typeof PrioritySchema>;
export type TransactionStatus = z.infer<typeof TransactionStatusSchema>;
export type Transaction = z.infer<typeof TransactionSchema>;
