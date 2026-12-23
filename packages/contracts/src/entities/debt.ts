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
 * ADR-048: the part of a financed purchase's refund taken off what is owed, with no cash. The
 * refund record holds the amount; the debt lists it so what is owed is read from the debt alone.
 * `status` follows the refund's.
 */
export const DebtRefundSchema = z.strictObject({
  refundId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  ...occurrence,
  status: TransactionStatusSchema,
});

/**
 * ADR-048: part of a debt let go while repayment continues, in either direction. Never income or
 * expense. A cancelled one stays in the history with the time it was cancelled.
 */
export const DebtForgivenessSchema = z.strictObject({
  id: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  ...occurrence,
  reason: WriteOffReasonSchema.nullable(),
  recordedAt: UtcTimestampSchema,
  cancelledAt: UtcTimestampSchema.nullable(),
});

/** ADR-048: part of a charge on money lent that the user let go, with no income. */
export const LentChargeWaiveSchema = z.strictObject({
  id: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  ...occurrence,
  recordedAt: UtcTimestampSchema,
});

/** ADR-048: an earlier amount and date of a charge on money lent, kept when it was corrected. */
export const LentChargeCorrectionSchema = z.strictObject({
  fromMinor: PositiveMinorAmountSchema,
  toMinor: PositiveMinorAmountSchema,
  from: z.strictObject(occurrence),
  recordedAt: UtcTimestampSchema,
});

/**
 * ADR-048 (EP-105): a charge on money lent, such as a late fee. It raises what the other person
 * owes with no wallet effect and no income; the part of a payment received that pays charges is
 * income then (A1). Charges are paid oldest first, derived from payments, never stored.
 */
export const LentChargeSchema = z
  .strictObject({
    id: UuidSchema,
    kind: DebtChargeKindSchema,
    amountMinor: PositiveMinorAmountSchema,
    ...occurrence,
    note: NoteSchema,
    recordedAt: UtcTimestampSchema,
    status: TransactionStatusSchema,
    waives: z.array(LentChargeWaiveSchema),
    corrections: z.array(LentChargeCorrectionSchema),
  })
  .refine((c) => c.waives.reduce((sum, w) => sum + w.amountMinor, 0) <= c.amountMinor, {
    message: 'waives cannot exceed the charge',
    path: ['waives'],
  });

/** `schemaVersion` of a debt that carries any ADR-048 field (EP-104, EP-105). */
export const ADR048_DEBT_SCHEMA_VERSION = 3;
/** `schemaVersion` of a debt that finances an asset (EP-117, ADR-054). */
export const EP117_DEBT_SCHEMA_VERSION = 4;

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
    /** EP-117 (ADR-054): the asset this debt financed. Never with `sourceTransactionId`. */
    sourceAssetId: UuidSchema.optional(),
    /** EP-038: the payment made with the purchase, on its date. */
    downPaymentSettlementId: UuidSchema.optional(),
    /** EP-038 (D6): charges on this debt, paid now or added to it. */
    charges: z.array(DebtChargeSchema).optional(),
    /** EP-038: price corrections of the financed purchase, oldest first. */
    principalCorrections: z.array(PrincipalCorrectionSchema).optional(),
    /** EP-038 (Q4): earlier write-offs, each reopened, oldest first. Never removed. */
    pastWriteOffs: z.array(PastWriteOffSchema).optional(),
    /** ADR-048: refunds of the financed purchase taken off what is owed. */
    refunds: z.array(DebtRefundSchema).optional(),
    /** ADR-048: partial forgiveness, oldest first, cancelled ones kept. */
    forgiveness: z.array(DebtForgivenessSchema).optional(),
    /** ADR-048: charges on money lent (receivable debts only). */
    lentCharges: z.array(LentChargeSchema).optional(),
  })
  .refine((d) => (d.personId === null) !== (d.counterpartyName === null), {
    message: 'a debt names a person or a counterparty, not both',
    path: ['counterpartyName'],
  })
  .refine((d) => (d.walletId === null) === (d.movementId === null), {
    message: 'a debt with cash has both a wallet and a movement',
    path: ['movementId'],
  })
  .refine((d) => d.sourceAssetId === undefined || d.sourceTransactionId === undefined, {
    message: 'a debt finances a purchase or an asset, not both',
    path: ['sourceAssetId'],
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
    /** ADR-048 (A1): 0 only for a payment that pays charges on money lent alone. */
    principalMinor: z.int().nonnegative(),
    /** Null only when the principal is 0: no repayment movement then (ADR-048). */
    movementId: UuidSchema.nullable(),
    interestMinor: PositiveMinorAmountSchema.nullable(),
    interestTransactionId: UuidSchema.nullable(),
    /**
     * ADR-048 (A1): the part of a payment received that pays charges on money lent, posted as an
     * income transaction. Both or neither; absent on every other payment.
     */
    chargeMinor: PositiveMinorAmountSchema.optional(),
    chargeTransactionId: UuidSchema.optional(),
    note: NoteSchema,
    status: TransactionStatusSchema,
  })
  .refine((s) => (s.interestMinor === null) === (s.interestTransactionId === null), {
    message: 'interest has both an amount and a transaction',
    path: ['interestTransactionId'],
  })
  .refine((s) => (s.chargeMinor === undefined) === (s.chargeTransactionId === undefined), {
    message: 'a charge part has both an amount and a transaction',
    path: ['chargeTransactionId'],
  })
  .refine((s) => (s.principalMinor === 0) === (s.movementId === null), {
    message: 'a payment with principal has a movement, and only then',
    path: ['movementId'],
  })
  .refine((s) => s.principalMinor > 0 || s.chargeMinor !== undefined, {
    message: 'a payment pays principal or charges',
    path: ['principalMinor'],
  });

/** `schemaVersion` of a payment with a charge part (ADR-048, A1). */
export const ADR048_SETTLEMENT_SCHEMA_VERSION = 2;

export type DebtDirection = z.infer<typeof DebtDirectionSchema>;
export type DebtWriteOff = z.infer<typeof DebtWriteOffSchema>;
export type DebtWriteOffKind = z.infer<typeof DebtWriteOffKindSchema>;
export type PastWriteOff = z.infer<typeof PastWriteOffSchema>;
export type DebtChargeKind = z.infer<typeof DebtChargeKindSchema>;
export type DebtChargeRebate = z.infer<typeof DebtChargeRebateSchema>;
export type DebtCharge = z.infer<typeof DebtChargeSchema>;
export type PrincipalCorrection = z.infer<typeof PrincipalCorrectionSchema>;
export type DebtRefund = z.infer<typeof DebtRefundSchema>;
export type DebtForgiveness = z.infer<typeof DebtForgivenessSchema>;
export type LentCharge = z.infer<typeof LentChargeSchema>;
export type LentChargeWaive = z.infer<typeof LentChargeWaiveSchema>;
export type Debt = z.infer<typeof DebtSchema>;
export type DebtSettlement = z.infer<typeof DebtSettlementSchema>;
