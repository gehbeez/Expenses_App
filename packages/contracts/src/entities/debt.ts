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

/**
 * EP-038 (Q5): `settlementDiscount` is what a lender let go when the debt was settled early
 * without naming it a rebate of charges; any other write-off is `writeOff` (ADR-004).
 */
export const DebtWriteOffKindSchema = z.enum(['writeOff', 'settlementDiscount']);

/** EP-038 (Q4): why a debt was written off, as the user typed it. */
export const WriteOffReasonSchema = z.string().trim().min(1).max(200);

/**
 * A write-off closes what is still owed, with no wallet effect (ADR-004, Batch 6 D8). EP-038
 * adds its kind and reason; a write-off without them is an EP-016 one.
 */
export const DebtWriteOffSchema = z.strictObject({
  amountMinor: PositiveMinorAmountSchema,
  ...occurrence,
  recordedAt: UtcTimestampSchema,
  kind: DebtWriteOffKindSchema.optional(),
  reason: WriteOffReasonSchema.nullable().optional(),
});

/** EP-038 (Q4): a write-off that was reopened, kept with the time it was reopened. */
export const PastWriteOffSchema = DebtWriteOffSchema.extend({ reopenedAt: UtcTimestampSchema });

/** EP-038 (D6): what a charge on a debt is for. */
export const DebtChargeKindSchema = z.enum(['financing', 'administrative', 'latePayment']);

/** EP-038 (Q1): part of a charge added to the debt that the lender gave back, with no cash. */
export const DebtChargeRebateSchema = z.strictObject({
  id: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  ...occurrence,
  recordedAt: UtcTimestampSchema,
});

/**
 * EP-038 (D6): a charge on a debt the user owes, recognized once as an expense. Paid now, its
 * expense moves the wallet; added to the debt (`addedToDebt`), its expense has no wallet effect
 * and the amount owed grows by it. `amountMinor` is the charge as first recorded; rebates are
 * listed apart (Q1), and the expense holds what is left.
 */
export const DebtChargeSchema = z
  .strictObject({
    id: UuidSchema,
    kind: DebtChargeKindSchema,
    addedToDebt: z.boolean(),
    amountMinor: PositiveMinorAmountSchema,
    transactionId: UuidSchema,
    ...occurrence,
    recordedAt: UtcTimestampSchema,
    status: TransactionStatusSchema,
    rebates: z.array(DebtChargeRebateSchema),
  })
  .refine((c) => c.addedToDebt || c.rebates.length === 0, {
    message: 'only a charge added to the debt can be rebated',
    path: ['rebates'],
  })
  .refine((c) => c.rebates.reduce((sum, r) => sum + r.amountMinor, 0) <= c.amountMinor, {
    message: 'rebates cannot exceed the charge',
    path: ['rebates'],
  });

/** EP-038 (ADR-021): a no-cash change of a financed purchase's price, kept for the audit trail. */
export const PrincipalCorrectionSchema = z.strictObject({
  id: UuidSchema,
  fromMinor: PositiveMinorAmountSchema,
  toMinor: PositiveMinorAmountSchema,
  ...occurrence,
  recordedAt: UtcTimestampSchema,
});

/** `schemaVersion` of a debt that carries any EP-038 field (D12, Q4); others stay at 1. */
export const EP038_DEBT_SCHEMA_VERSION = 2;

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
    /**
     * EP-038 (D7, Q3): one reminder 1 day after an installment's due date while it is not fully
     * paid. Absent or false: none (off by default).
     */
    overdueReminder: z.boolean().optional(),
    note: NoteSchema,
    writeOff: DebtWriteOffSchema.nullable(),
    status: TransactionStatusSchema,
    /** EP-038: the financed purchase this debt pays for (ADR-021). */
    sourceTransactionId: UuidSchema.optional(),
    /** EP-038: the payment made with the purchase, on its date. */
    downPaymentSettlementId: UuidSchema.optional(),
    /** EP-038 (D6): charges on this debt, paid now or added to it. */
    charges: z.array(DebtChargeSchema).optional(),
    /** EP-038: price corrections of the financed purchase, oldest first. */
    principalCorrections: z.array(PrincipalCorrectionSchema).optional(),
    /** EP-038 (Q4): earlier write-offs, each reopened, oldest first. Never removed. */
    pastWriteOffs: z.array(PastWriteOffSchema).optional(),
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
export type DebtWriteOffKind = z.infer<typeof DebtWriteOffKindSchema>;
export type PastWriteOff = z.infer<typeof PastWriteOffSchema>;
export type DebtChargeKind = z.infer<typeof DebtChargeKindSchema>;
export type DebtChargeRebate = z.infer<typeof DebtChargeRebateSchema>;
export type DebtCharge = z.infer<typeof DebtChargeSchema>;
export type PrincipalCorrection = z.infer<typeof PrincipalCorrectionSchema>;
export type Debt = z.infer<typeof DebtSchema>;
export type DebtSettlement = z.infer<typeof DebtSettlementSchema>;
