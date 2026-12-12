import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { PositiveMinorAmountSchema, UuidSchema } from '../primitives.ts';
import { Last4Schema, MonthDaySchema, safeLabel } from './paymentCard.ts';
import { ReminderDaysSchema } from './reminder.ts';

/** Schema version of new wallet details. */
export const WALLET_DETAILS_SCHEMA_VERSION = 1;

/**
 * A wallet's bank details and credit terms (EP-041, ADR-032 as amended; Batch 11 option A,
 * 2026-12-12). Its own record, at most one per wallet (the id is derived from the wallet's), so the
 * wallet record keeps its shape and older apps keep reading and editing it. Labels and terms only:
 * nothing here posts, holds a balance or counts as available cash (ADR-024). Credit terms exist
 * only while the wallet is a credit wallet.
 */
export const WalletDetailsSchema = z.strictObject({
  ...recordMeta,
  walletId: UuidSchema,
  /** The bank's name; never a full account number. */
  bankName: safeLabel(60).nullable(),
  /** At most the last four digits of the account (ADR-032). */
  accountLast4: Last4Schema.nullable(),
  /** A credit wallet's limit, for the account and every card on it; never a balance. */
  creditLimitMinor: PositiveMinorAmountSchema.nullable(),
  statementDay: MonthDaySchema.nullable(),
  paymentDueDay: MonthDaySchema.nullable(),
  /** Days before the payment due date to remind (ADR-043); null means none. */
  dueReminderDaysBefore: ReminderDaysSchema.nullable(),
});

export type WalletDetails = z.infer<typeof WalletDetailsSchema>;
