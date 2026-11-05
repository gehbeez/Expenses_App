import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, PositiveMinorAmountSchema, UuidSchema } from '../primitives.ts';
import { MovementPurposeSchema } from './ledgerEntry.ts';
import { occurrence } from './occurrence.ts';
import { NoteSchema, TransactionStatusSchema } from './transaction.ts';

/** The record a movement belongs to. Null until the debt, asset or holding modules exist. */
export const MovementSubjectSchema = z.strictObject({
  type: z.enum(['debt', 'asset', 'holding']),
  id: UuidSchema,
});

/**
 * Cash moving without being income or expense: debt principal, and asset and investment
 * purchases and sales (ADR-019). The purpose sets the direction, and the amount is always
 * positive, in the wallet's currency (ADR-001).
 */
export const MovementSchema = z.strictObject({
  ...recordMeta,
  ...occurrence,
  walletId: UuidSchema,
  purpose: MovementPurposeSchema,
  amountMinor: PositiveMinorAmountSchema,
  currency: CurrencyCodeSchema,
  subject: MovementSubjectSchema.nullable(),
  note: NoteSchema,
  status: TransactionStatusSchema,
});

export type MovementSubject = z.infer<typeof MovementSubjectSchema>;
export type Movement = z.infer<typeof MovementSchema>;
