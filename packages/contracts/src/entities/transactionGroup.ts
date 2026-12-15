import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema } from '../primitives.ts';
import { TransactionStatusSchema } from './transaction.ts';

/** Schema version of new purchase groups. */
export const TRANSACTION_GROUP_SCHEMA_VERSION = 1;
/** A purchase paid from several wallets has 2 to 10 payments (ADR-052, D8). */
export const MIN_GROUP_PAYMENTS = 2;
export const MAX_GROUP_PAYMENTS = 10;

/**
 * One purchase paid from several wallets (ADR-022, ADR-052). It holds no money: its payments are
 * ordinary expenses carrying its id as `groupId`, and its total is theirs. Created and voided only
 * by the group commands, with all its payments, atomically.
 */
export const TransactionGroupSchema = z.strictObject({
  ...recordMeta,
  currency: CurrencyCodeSchema,
  status: TransactionStatusSchema,
});

export type TransactionGroup = z.infer<typeof TransactionGroupSchema>;
