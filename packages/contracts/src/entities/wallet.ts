import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
} from '../primitives.ts';
import { Last4Schema, MonthDaySchema, safeLabel } from './paymentCard.ts';
import { ReminderDaysSchema } from './reminder.ts';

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
   * EP-041 (ADR-032): the bank's name and the account's last four digits, on bank and credit
   * wallets. Optional and additive under ADR-018; never a full number.
   */
  bankName: safeLabel(60).optional(),
  accountLast4: Last4Schema.optional(),
  /**
   * EP-041 (ADR-032 as amended 2026-12-11): a credit wallet's terms, for the account and every card
   * on it. The limit is never a balance and never available cash (ADR-024); the dates post nothing.
   */
  creditLimitMinor: PositiveMinorAmountSchema.optional(),
  statementDay: MonthDaySchema.optional(),
  paymentDueDay: MonthDaySchema.optional(),
  /** Days before the payment due date to remind (ADR-043); absent or null means none. */
  dueReminderDaysBefore: ReminderDaysSchema.nullable().optional(),
});

export type WalletType = z.infer<typeof WalletTypeSchema>;
export type Wallet = z.infer<typeof WalletSchema>;
