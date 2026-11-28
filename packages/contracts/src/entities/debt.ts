import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  LocalDateSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
  UuidSchema,
} from '../primitives.ts';
import { occurrence } from './occurrence.ts';
import { NoteSchema, TransactionStatusSchema } from './transaction.ts';
import { ReminderDaysSchema } from './reminder.ts';

/** `receivable`: owed to me. `payable`: I owe (S15). */
export const DebtDirectionSchema = z.enum(['receivable', 'payable']);

export const CounterpartyNameSchema = z.string().trim().min(1).max(80);

/** A write-off closes what is still owed, with no wallet effect (ADR-004, Batch 6 D8). */
export const DebtWriteOffSchema = z.strictObject({
  amountMinor: PositiveMinorAmountSchema,
  ...occurrence,
  recordedAt: UtcTimestampSchema,
});

/**
 * Money owed to or by the user (ADR-004). The debt is a record outside the ledger: only its
 * movements post, the opening one when cash moved (`DEBT_LEND` or `DEBT_BORROW`) and each
 * repayment's. The outstanding amount is never stored; it is the principal minus active
 * settlements minus any write-off. The counterparty is a person or a typed name.
 */
export const DebtSchema = z
  .strictObject({
    ...recordMeta,
    ...occurrence,
    direction: DebtDirectionSchema,
    personId: UuidSchema.nullable(),
    counterpartyName: CounterpartyNameSchema.nullable(),
    principalMinor: PositiveMinorAmountSchema,
    currency: CurrencyCodeSchema,
    /** The wallet and movement of the cash that moved when the debt was made, or null. */
    walletId: UuidSchema.nullable(),
    movementId: UuidSchema.nullable(),
    dueDate: LocalDateSchema.nullable(),
    /** EP-033: days before the due date to remind; absent or null means none (ADR-043). */
    reminderDaysBefore: ReminderDaysSchema.nullable().optional(),
    note: NoteSchema,
    writeOff: DebtWriteOffSchema.nullable(),
    status: TransactionStatusSchema,
  })
  .refine((d) => (d.personId === null) !== (d.counterpartyName === null), {
    message: 'a debt names a person or a counterparty, not both',
    path: ['counterpartyName'],
  })
  .refine((d) => (d.walletId === null) === (d.movementId === null), {
    message: 'a debt with cash has both a wallet and a movement',
    path: ['movementId'],
  });

/**
 * One payment toward a debt (ADR-004, ADR-021): a repayment movement for the principal and, when
 * the user entered interest, an interest transaction. Posted, voided and synced together.
 */
export const DebtSettlementSchema = z
  .strictObject({
    ...recordMeta,
    ...occurrence,
    debtId: UuidSchema,
    walletId: UuidSchema,
    currency: CurrencyCodeSchema,
    principalMinor: PositiveMinorAmountSchema,
    movementId: UuidSchema,
    interestMinor: PositiveMinorAmountSchema.nullable(),
    interestTransactionId: UuidSchema.nullable(),
    note: NoteSchema,
    status: TransactionStatusSchema,
  })
  .refine((s) => (s.interestMinor === null) === (s.interestTransactionId === null), {
    message: 'interest has both an amount and a transaction',
    path: ['interestTransactionId'],
  });

export type DebtDirection = z.infer<typeof DebtDirectionSchema>;
export type DebtWriteOff = z.infer<typeof DebtWriteOffSchema>;
export type Debt = z.infer<typeof DebtSchema>;
export type DebtSettlement = z.infer<typeof DebtSettlementSchema>;
