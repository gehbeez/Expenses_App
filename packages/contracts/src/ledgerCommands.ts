import { z } from 'zod';
import { commandSchema } from './commands.ts';
import {
  AllocationsSchema,
  NoteSchema,
  PrioritySchema,
  TransactionKindSchema,
  TransactionOriginSchema,
} from './entities/transaction.ts';
import { MovementPurposeSchema } from './entities/ledgerEntry.ts';
import { MovementSubjectSchema } from './entities/movement.ts';
import {
  CounterpartyNameSchema,
  DebtChargeKindSchema,
  DebtDirectionSchema,
  WriteOffReasonSchema,
} from './entities/debt.ts';
import { occurrence } from './entities/occurrence.ts';
import {
  AssetDepreciationSchema,
  AssetDisposalKindSchema,
  AssetKindSchema,
  AssetNameSchema,
  AssetValueSchema,
  OwnershipBasisPointsSchema,
} from './entities/asset.ts';
import { IncomeReturnLineSchema, MAX_INCOME_RETURN_PARTS } from './entities/refund.ts';
import {
  EnteredWeightSchema,
  GoldFormSchema,
  GoldPuritySchema,
  GramsSchema,
  HoldingNameSchema,
  PurchaseAmountsSchema,
  SaleAmountsSchema,
  TradeConversionSchema,
  WeightUnitSchema,
} from './entities/holding.ts';
import { ReminderDaysSchema } from './entities/reminder.ts';
import {
  CurrencyCodeSchema,
  DecimalRateSchema,
  LocalDateSchema,
  MinorAmountSchema,
  PositiveMinorAmountSchema,
  UuidSchema,
} from './primitives.ts';

// Ledger commands (EP-006). Record IDs are chosen by the caller so a retried command
// refers to the same record. Currencies are not sent: each record uses its wallet's
// currency (ADR-001).

const transactionFields = {
  transactionId: UuidSchema,
  kind: TransactionKindSchema,
  walletId: UuidSchema,
  categoryId: UuidSchema.nullable(),
  amountMinor: PositiveMinorAmountSchema,
  /** EP-048: the lines of a split transaction, with `categoryId` null (ADR-022). */
  allocations: AllocationsSchema.optional(),
  note: NoteSchema,
  /** Expenses only (FR-003); the ledger rejects a priority on income. */
  priority: PrioritySchema.nullable(),
  affectsBalance: z.boolean(),
  inReports: z.boolean(),
  ...occurrence,
};

/** Optional transfer fee: a separate expense from the source wallet (ADR-003). */
const TransferFeeSchema = z.strictObject({
  transactionId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  categoryId: UuidSchema,
});

const transferFields = {
  transferId: UuidSchema,
  sourceWalletId: UuidSchema,
  destinationWalletId: UuidSchema,
  sourceAmountMinor: PositiveMinorAmountSchema,
  destinationAmountMinor: PositiveMinorAmountSchema,
  rate: DecimalRateSchema.nullable(),
  note: NoteSchema,
  fee: TransferFeeSchema.nullable(),
  ...occurrence,
};

const movementFields = {
  movementId: UuidSchema,
  walletId: UuidSchema,
  purpose: MovementPurposeSchema,
  amountMinor: PositiveMinorAmountSchema,
  subject: MovementSubjectSchema.nullable(),
  note: NoteSchema,
  ...occurrence,
};

const requireExpectedVersion = {
  message: 'expectedVersion is required to change an existing record',
  path: ['expectedVersion'],
};

export const PostOpeningCommandSchema = commandSchema(
  'wallet.postOpening',
  z.strictObject({ walletId: UuidSchema, amountMinor: MinorAmountSchema, ...occurrence }),
);

/** The user enters the real balance; an ADJUSTMENT entry posts the difference (ADR-002). */
export const AdjustBalanceCommandSchema = commandSchema(
  'wallet.adjustBalance',
  z.strictObject({ walletId: UuidSchema, targetBalanceMinor: MinorAmountSchema, ...occurrence }),
);

/**
 * The user changes the opening balance (ADR-002, EP-009): the OPENING entry stays and an
 * `openingCorrection` ADJUSTMENT posts the difference, dated at the opening entry's date.
 */
export const CorrectOpeningCommandSchema = commandSchema(
  'wallet.correctOpening',
  z.strictObject({ walletId: UuidSchema, openingMinor: MinorAmountSchema }),
);

export const RecordTransactionCommandSchema = commandSchema(
  'transaction.record',
  z.strictObject({ ...transactionFields, origin: TransactionOriginSchema.optional() }),
);

/** Full replacement of a transaction; may move it to another wallet. */
export const ReviseTransactionCommandSchema = commandSchema(
  'transaction.revise',
  z.strictObject(transactionFields),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * Changes a transaction's category or metadata (ADR-020). Updates the record and its version, and
 * never posts a ledger entry. Sends the full values of its fields, the split lines included.
 */
export const AnnotateTransactionCommandSchema = commandSchema(
  'transaction.annotate',
  z.strictObject({
    transactionId: UuidSchema,
    categoryId: UuidSchema.nullable(),
    /** EP-048: the full set of lines; absent means the transaction is not split. */
    allocations: AllocationsSchema.optional(),
    note: NoteSchema,
    priority: PrioritySchema.nullable(),
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

export const VoidTransactionCommandSchema = commandSchema(
  'transaction.void',
  z.strictObject({ transactionId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

export const RecordTransferCommandSchema = commandSchema(
  'transfer.record',
  z.strictObject(transferFields),
);

export const ReviseTransferCommandSchema = commandSchema(
  'transfer.revise',
  z.strictObject(transferFields),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Changes a transfer's note (ADR-020). Never posts a ledger entry. */
export const AnnotateTransferCommandSchema = commandSchema(
  'transfer.annotate',
  z.strictObject({ transferId: UuidSchema, note: NoteSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

export const VoidTransferCommandSchema = commandSchema(
  'transfer.void',
  z.strictObject({ transferId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

export const RecordMovementCommandSchema = commandSchema(
  'movement.record',
  z.strictObject(movementFields),
);

/** Full replacement of a movement; may move it to another wallet (ADR-019). */
export const ReviseMovementCommandSchema = commandSchema(
  'movement.revise',
  z.strictObject(movementFields),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

export const VoidMovementCommandSchema = commandSchema(
  'movement.void',
  z.strictObject({ movementId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

const refundFields = {
  refundId: UuidSchema,
  walletId: UuidSchema,
  /** The cash, in the wallet's currency. */
  amountMinor: PositiveMinorAmountSchema,
  /** Null for an unlinked refund. */
  originalTransactionId: UuidSchema.nullable(),
  /** Unlinked refunds only: a linked one reads its category from the original. */
  categoryId: UuidSchema.nullable(),
  /** In the original's currency; required when that differs from the wallet's (ADR-025). */
  appliedAmountMinor: PositiveMinorAmountSchema.nullable(),
  /** Stored and shown, never used to work out an amount here. */
  rate: DecimalRateSchema.nullable(),
  rateDate: LocalDateSchema.nullable(),
  note: NoteSchema,
  ...occurrence,
};

export const RecordRefundCommandSchema = commandSchema(
  'refund.record',
  z.strictObject(refundFields),
);

/** Full replacement of a refund; reverses and re-posts (ADR-002). The link does not change. */
export const ReviseRefundCommandSchema = commandSchema(
  'refund.revise',
  z.strictObject(refundFields),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

export const VoidRefundCommandSchema = commandSchema(
  'refund.void',
  z.strictObject({ refundId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * Changes a refund's note, and an unlinked refund's category (ADR-039). Updates the record and its
 * version, and never posts a ledger entry. A linked refund's category is null: it reads it from
 * the original (ADR-025).
 */
export const AnnotateRefundCommandSchema = commandSchema(
  'refund.annotate',
  z.strictObject({ refundId: UuidSchema, categoryId: UuidSchema.nullable(), note: NoteSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Attaches an unlinked refund to its expense. Never posts a ledger entry (ADR-025). */
export const LinkRefundCommandSchema = commandSchema(
  'refund.link',
  z.strictObject({
    refundId: UuidSchema,
    originalTransactionId: UuidSchema,
    appliedAmountMinor: PositiveMinorAmountSchema.nullable(),
    rate: DecimalRateSchema.nullable(),
    rateDate: LocalDateSchema.nullable(),
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Voids a transfer and its fee's refunds together, after the user confirms (ADR-025). */
export const VoidTransferWithFeeRefundsCommandSchema = commandSchema(
  'transfer.voidWithFeeRefunds',
  z.strictObject({ transferId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

// Debts (ADR-004, ADR-019, ADR-021; Batch 6 plan). The debt record posts nothing itself; its
// movements do. Every limit is checked against active settlements, so the server enforces it too.

/** Cash that moved when a debt was made: one `DEBT_LEND` or `DEBT_BORROW` movement. */
const DebtCashSchema = z.strictObject({ walletId: UuidSchema, movementId: UuidSchema });

const counterparty = {
  personId: UuidSchema.nullable(),
  counterpartyName: CounterpartyNameSchema.nullable(),
};

export const OpenDebtCommandSchema = commandSchema(
  'debt.open',
  z.strictObject({
    debtId: UuidSchema,
    direction: DebtDirectionSchema,
    ...counterparty,
    principalMinor: PositiveMinorAmountSchema,
    /** Must equal the cash wallet's currency, when cash moved. */
    currency: CurrencyCodeSchema,
    cash: DebtCashSchema.nullable(),
    dueDate: LocalDateSchema.nullable(),
    /** EP-033: days before the due date to remind (ADR-043); absent or null for none. */
    reminderDaysBefore: ReminderDaysSchema.nullable().optional(),
    note: NoteSchema,
    ...occurrence,
  }),
);

/** Changes a debt's principal, date or cash. A cash movement is reversed and replaced (ADR-002). */
export const ReviseDebtCommandSchema = commandSchema(
  'debt.revise',
  z.strictObject({
    debtId: UuidSchema,
    principalMinor: PositiveMinorAmountSchema,
    cash: DebtCashSchema.nullable(),
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Changes who, the due date, the reminder and the note. Never posts a ledger entry (ADR-020). */
export const AnnotateDebtCommandSchema = commandSchema(
  'debt.annotate',
  z.strictObject({
    debtId: UuidSchema,
    ...counterparty,
    dueDate: LocalDateSchema.nullable(),
    /** EP-033: absent leaves the reminder as it is (ADR-043). */
    reminderDaysBefore: ReminderDaysSchema.nullable().optional(),
    /** EP-038 (D7, Q3): absent leaves the overdue reminder as it is. */
    overdueReminder: z.boolean().optional(),
    note: NoteSchema,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Only a debt with no active settlement; reverses its opening movement. */
export const VoidDebtCommandSchema = commandSchema(
  'debt.void',
  z.strictObject({ debtId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Interest entered by the user with a payment (ADR-021): an expense when paid, income when received. */
const DebtInterestSchema = z.strictObject({
  transactionId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  categoryId: UuidSchema,
});

/** The part of a payment above what is owed, recorded as a new debt the other way (ADR-004). */
const DebtExcessSchema = z.strictObject({
  debtId: UuidSchema,
  movementId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

/**
 * One payment toward a debt, in one command (ADR-021): a repayment movement for the principal,
 * optional interest, and optional excess as a new opposite debt. The principal may not exceed
 * what is still owed; with an excess it must equal it.
 */
export const SettleDebtCommandSchema = commandSchema(
  'debt.settle',
  z.strictObject({
    settlementId: UuidSchema,
    debtId: UuidSchema,
    walletId: UuidSchema,
    /** Null only with a principal of 0 (ADR-048, A1). */
    movementId: UuidSchema.nullable(),
    /** 0 only for a payment of charges on money lent alone (ADR-048, A1). */
    principalMinor: z.int().nonnegative(),
    interest: DebtInterestSchema.nullable(),
    /**
     * ADR-048 (A1): on money lent, the part paying charges, as the user split it: income in
     * `categoryId`. Absent or null: none.
     */
    charge: DebtInterestSchema.nullable().optional(),
    excess: DebtExcessSchema.nullable(),
    note: NoteSchema,
    /**
     * EP-038: the debt's principal plus charges added to it, as this device saw them. When a
     * correction, charge or rebate from another device changed it, the payment is refused and
     * waits for review (ADR-021). Absent: not checked.
     */
    expectedBasisMinor: MinorAmountSchema.optional(),
    ...occurrence,
  }),
)
  .refine((c) => (c.payload.principalMinor === 0) === (c.payload.movementId === null), {
    message: 'a payment with principal has a movement, and only then',
    path: ['payload', 'movementId'],
  })
  .refine(
    (c) => c.payload.principalMinor > 0 || (c.payload.charge != null && c.payload.excess === null),
    { message: 'a payment pays principal or charges', path: ['payload', 'principalMinor'] },
  );

/** Reverses a payment's movement and interest together; the debt is owed again (ADR-021). */
export const VoidSettlementCommandSchema = commandSchema(
  'debt.voidSettlement',
  z.strictObject({ settlementId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Closes what is still owed with no wallet effect (ADR-004, Batch 6 D8). */
export const WriteOffDebtCommandSchema = commandSchema(
  'debt.writeOff',
  z.strictObject({
    debtId: UuidSchema,
    /** EP-038 (Q4): why, as typed; absent or null for none. */
    reason: WriteOffReasonSchema.nullable().optional(),
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Undoes a write-off; EP-038 (Q4) keeps it in the debt's history. */
export const ReopenDebtCommandSchema = commandSchema(
  'debt.reopen',
  z.strictObject({ debtId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

// Financed purchases and debt charges (EP-038; ADR-021, ADR-030). Each is one command with one
// idempotency key, so every record it touches is written together or not at all (D24).

/**
 * EP-038 (D6): a charge on a debt the user owes. Paid now, `walletId` pays it; added to the debt,
 * `walletId` holds its expense, which moves no balance. Both in the debt's currency.
 */
export const DebtChargeInputSchema = z.strictObject({
  chargeId: UuidSchema,
  transactionId: UuidSchema,
  kind: DebtChargeKindSchema,
  amountMinor: PositiveMinorAmountSchema,
  addedToDebt: z.boolean(),
  walletId: UuidSchema,
  categoryId: UuidSchema,
  note: NoteSchema,
});

/** The payment made with a financed purchase, on its date (ADR-021). Never an expense. */
const DownPaymentSchema = z.strictObject({
  settlementId: UuidSchema,
  movementId: UuidSchema,
  walletId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

/** Most charges recorded with one purchase. */
export const MAX_PURCHASE_CHARGES = 10;

/**
 * An everyday purchase paid in installments (ADR-021): the expense for the price, with no wallet
 * effect, in `walletId` (the debt's currency); a payable debt for the price with no cash; an
 * optional down payment; optional charges.
 */
export const CreateFinancedPurchaseCommandSchema = commandSchema(
  'financedPurchase.create',
  z.strictObject({
    transactionId: UuidSchema,
    debtId: UuidSchema,
    walletId: UuidSchema,
    categoryId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    note: NoteSchema,
    priority: PrioritySchema.nullable(),
    ...counterparty,
    dueDate: LocalDateSchema.nullable(),
    reminderDaysBefore: ReminderDaysSchema.nullable().optional(),
    debtNote: NoteSchema,
    downPayment: DownPaymentSchema.nullable(),
    charges: z.array(DebtChargeInputSchema).max(MAX_PURCHASE_CHARGES),
    ...occurrence,
  }),
);

/**
 * ADR-021: corrects a financed purchase's price: REVERSAL and replacement of the purchase and a
 * no-cash correction on its debt. `expectedRepaidMinor` is the principal repaid as this device
 * saw it; a payment from another device in between sends the correction to review.
 */
export const CorrectFinancedPurchaseCommandSchema = commandSchema(
  'financedPurchase.correct',
  z.strictObject({
    transactionId: UuidSchema,
    correctionId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    expectedRepaidMinor: MinorAmountSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** EP-038 (D6, Q6): a charge on a debt the user owes, such as a late payment fee. */
export const AddDebtChargeCommandSchema = commandSchema(
  'debt.addCharge',
  z.strictObject({ debtId: UuidSchema, charge: DebtChargeInputSchema, ...occurrence }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Cancels a charge entered by mistake: its expense is reversed (ADR-002). */
export const VoidDebtChargeCommandSchema = commandSchema(
  'debt.voidCharge',
  z.strictObject({ debtId: UuidSchema, chargeId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * EP-038 (Q1): the lender gives back part of a charge added to the debt. No cash: the charge's
 * expense is reversed and replaced at what is left, on its own date, and the amount owed falls.
 */
export const RebateDebtChargeCommandSchema = commandSchema(
  'debt.rebateCharge',
  z.strictObject({
    debtId: UuidSchema,
    chargeId: UuidSchema,
    rebateId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    expectedRepaidMinor: MinorAmountSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

const EarlyRebateSchema = z.strictObject({
  chargeId: UuidSchema,
  rebateId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

/**
 * EP-038 (D4, Q5): settles a debt in full now. The final payment (with any settlement fee typed
 * as its interest), the rebates of charges and the settlement discount add up exactly to the
 * amount owed, so nothing is counted under two of them.
 */
export const SettleDebtEarlyCommandSchema = commandSchema(
  'debt.settleEarly',
  z.strictObject({
    settlementId: UuidSchema,
    debtId: UuidSchema,
    walletId: UuidSchema,
    movementId: UuidSchema,
    principalMinor: PositiveMinorAmountSchema,
    interest: DebtInterestSchema.nullable(),
    rebates: z.array(EarlyRebateSchema).max(MAX_PURCHASE_CHARGES),
    discount: z
      .strictObject({
        amountMinor: PositiveMinorAmountSchema,
        reason: WriteOffReasonSchema.nullable(),
      })
      .nullable(),
    note: NoteSchema,
    expectedRepaidMinor: MinorAmountSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

// ADR-048 (EP-104, EP-105): refunds of a financed purchase, partial forgiveness and charges on
// money lent. Each carries what was owed as its device saw it (`expectedOwedMinor`); when another
// device changed it, the server refuses the command and it waits for review (ADR-007).

/** The cash part of a Return: an ADR-025 refund to a wallet, counted in its balance. */
const ReturnWalletPartSchema = z.strictObject({
  refundId: UuidSchema,
  walletId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  /** In the purchase's currency; required when the wallet's differs (ADR-025). */
  appliedAmountMinor: PositiveMinorAmountSchema.nullable(),
  rate: DecimalRateSchema.nullable(),
  rateDate: LocalDateSchema.nullable(),
});

/** The part of a Return taken off what is owed: no cash, in the debt's currency. */
const ReturnDebtPartSchema = z.strictObject({
  refundId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

/**
 * ADR-048: one Return of a financed purchase, as one command: a refund to a wallet, one off what
 * is owed, or both, on one date. All or nothing. `expectedRefundedMinor` is the purchase's
 * refunded total as this device saw it.
 */
export const ReturnFinancedPurchaseCommandSchema = commandSchema(
  'financedPurchase.return',
  z.strictObject({
    returnId: UuidSchema,
    transactionId: UuidSchema,
    wallet: ReturnWalletPartSchema.nullable(),
    debt: ReturnDebtPartSchema.nullable(),
    note: NoteSchema,
    expectedOwedMinor: MinorAmountSchema,
    expectedRefundedMinor: MinorAmountSchema,
    ...occurrence,
  }),
)
  .refine((c) => c.payload.wallet !== null || c.payload.debt !== null, {
    message: 'a return has a wallet part, a debt part or both',
    path: ['payload'],
  })
  .refine(
    (c) => c.payload.debt === null || c.expectedVersion !== undefined,
    requireExpectedVersion,
  );

/** ADR-048: lets part of a debt go, in either direction, with no cash, income or expense. */
export const ForgiveDebtCommandSchema = commandSchema(
  'debt.forgive',
  z.strictObject({
    debtId: UuidSchema,
    forgivenessId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    reason: WriteOffReasonSchema.nullable(),
    expectedOwedMinor: MinorAmountSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** ADR-048: cancels a forgiveness; it stays in the history and what is owed rises again. */
export const CancelForgivenessCommandSchema = commandSchema(
  'debt.cancelForgiveness',
  z.strictObject({ debtId: UuidSchema, forgivenessId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** ADR-048 (EP-105): a charge on money lent; no wallet effect and no income. */
export const AddLentChargeCommandSchema = commandSchema(
  'debt.addLentCharge',
  z.strictObject({
    debtId: UuidSchema,
    chargeId: UuidSchema,
    kind: DebtChargeKindSchema,
    amountMinor: PositiveMinorAmountSchema,
    note: NoteSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** ADR-048: corrects a charge on money lent; never below what is paid of it. */
export const CorrectLentChargeCommandSchema = commandSchema(
  'debt.correctLentCharge',
  z.strictObject({
    debtId: UuidSchema,
    chargeId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    expectedOwedMinor: MinorAmountSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** ADR-048 (A2): lets part of an unpaid charge on money lent go, with no income. */
export const WaiveLentChargeCommandSchema = commandSchema(
  'debt.waiveLentCharge',
  z.strictObject({
    debtId: UuidSchema,
    chargeId: UuidSchema,
    waiveId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    expectedOwedMinor: MinorAmountSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** ADR-048: cancels a charge on money lent entered by mistake, while nothing of it is paid. */
export const VoidLentChargeCommandSchema = commandSchema(
  'debt.voidLentCharge',
  z.strictObject({
    debtId: UuidSchema,
    chargeId: UuidSchema,
    expectedOwedMinor: MinorAmountSchema,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * ADR-049 (EP-113): gives back a paid charge on money lent, from one wallet in the debt's
 * currency. Each part names the payment it returns, with what that payment paid of the charge
 * and what had been returned of it as this device saw them; when another device changed either,
 * the server refuses it and it waits for review (ADR-007).
 */
export const ReturnLentChargeCommandSchema = commandSchema(
  'debt.returnCharge',
  z.strictObject({
    debtId: UuidSchema,
    chargeId: UuidSchema,
    refundId: UuidSchema,
    walletId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    parts: z
      .array(
        z.strictObject({
          paymentId: UuidSchema,
          amountMinor: PositiveMinorAmountSchema,
          expectedPaidMinor: MinorAmountSchema,
          expectedReturnedMinor: MinorAmountSchema,
        }),
      )
      .min(1)
      .max(MAX_INCOME_RETURN_PARTS),
    note: NoteSchema,
    ...occurrence,
  }),
)
  .refine(
    (c) =>
      c.payload.parts.reduce((sum, part) => sum + part.amountMinor, 0) === c.payload.amountMinor,
    { message: 'the parts add up to the amount', path: ['payload', 'parts'] },
  )
  .refine(
    (c) => new Set(c.payload.parts.map((part) => part.paymentId)).size === c.payload.parts.length,
    { message: 'one part per payment', path: ['payload', 'parts'] },
  );

/**
 * ADR-050 (EP-116): gives back part or all of an income transaction. One `INCOME_RETURN` entry
 * takes the cash out of the wallet; the income never changes. In another currency both amounts are
 * typed (ADR-025); a return of split income says what it gives back of each line, in the income's
 * currency.
 */
export const ReturnIncomeCommandSchema = commandSchema(
  'income.return',
  z.strictObject({
    refundId: UuidSchema,
    transactionId: UuidSchema,
    walletId: UuidSchema,
    /** The cash, in the wallet's currency. */
    amountMinor: PositiveMinorAmountSchema,
    /** In the income's currency; required when that differs from the wallet's. */
    appliedAmountMinor: PositiveMinorAmountSchema.nullable(),
    rate: DecimalRateSchema.nullable(),
    rateDate: LocalDateSchema.nullable(),
    /** Split income only: what each line gives back, adding up to the applied amount. */
    lines: z.array(IncomeReturnLineSchema).min(1).max(200).nullable(),
    note: NoteSchema,
    ...occurrence,
  }),
).refine(
  (c) =>
    c.payload.lines === null ||
    new Set(c.payload.lines.map((l) => l.categoryId)).size === c.payload.lines.length,
  { message: 'one line per category', path: ['payload', 'lines'] },
);

/** EP-017 (ADR-022, ADR-052): one payment of a purchase paid from several wallets. */
const GroupPaymentSchema = z.strictObject({
  transactionId: UuidSchema,
  walletId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

/**
 * Records a purchase paid from 2 to 10 wallets in one currency: the group and one ordinary expense
 * per wallet, atomically, with one key (ADR-052, D8). The purchase's category, or its split, is
 * spread over the payments in proportion.
 */
export const RecordGroupCommandSchema = commandSchema(
  'group.record',
  z.strictObject({
    groupId: UuidSchema,
    categoryId: UuidSchema.nullable(),
    allocations: AllocationsSchema.optional(),
    payments: z.array(GroupPaymentSchema).min(2).max(10),
    note: NoteSchema,
    priority: PrioritySchema.nullable(),
    affectsBalance: z.boolean(),
    inReports: z.boolean(),
    ...occurrence,
  }),
);

/**
 * Sets a purchase's categories from its confirmed receipt (ADR-052): each payment's categories,
 * spread in proportion, in one command. A category edit: it posts nothing (ADR-020).
 */
const SeenPaymentSchema = z.strictObject({
  transactionId: UuidSchema,
  expectedVersion: z.int().nonnegative(),
});

export const AnnotateGroupCommandSchema = commandSchema(
  'group.annotate',
  z.strictObject({
    groupId: UuidSchema,
    categoryId: UuidSchema.nullable(),
    allocations: AllocationsSchema.optional(),
    /** The payments' versions as the device saw them; a change since is a conflict. */
    payments: z.array(SeenPaymentSchema).min(1).max(10),
  }),
);

/**
 * Voids every live payment of a purchase and the group ("Delete whole purchase", D9). It names
 * the live payments at the versions the device saw, so a payment changed on another device in
 * the meantime is a conflict, never voided unseen (ADR-007).
 */
export const VoidGroupCommandSchema = commandSchema(
  'group.void',
  z.strictObject({ groupId: UuidSchema, payments: z.array(SeenPaymentSchema).max(10) }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

// Assets (EP-042 part 1; ADR-019, ADR-023). The asset record posts nothing itself; its cash does,
// as an `ASSET_BUY` or `ASSET_SELL` movement with the asset as subject, written only by these
// commands, so the asset and its cash never drift apart (as debts, EP-016).

/** Cash that moved for an asset: the wallet (in the asset's currency, A2), movement and amount. */
const AssetCashSchema = z.strictObject({
  walletId: UuidSchema,
  movementId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

/** What the user can change on an asset without moving money (ADR-020). */
const assetDetails = {
  name: AssetNameSchema,
  kind: AssetKindSchema,
  valueMinor: AssetValueSchema,
  ownershipBasisPoints: OwnershipBasisPointsSchema,
  note: NoteSchema,
};

/** Records an asset and, when bought with cash, its `ASSET_BUY` movement, atomically. */
export const AcquireAssetCommandSchema = commandSchema(
  'asset.acquire',
  z.strictObject({
    assetId: UuidSchema,
    ...assetDetails,
    currency: CurrencyCodeSchema,
    cash: AssetCashSchema.nullable(),
    ...occurrence,
  }),
);

/**
 * EP-117 (ADR-054, ADR-021): an asset bought with a loan or in installments, in one commit: the
 * asset; the down payment, if any, as an `ASSET_BUY` from a wallet in the asset's currency; a
 * payable debt for the rest of the price with no cash; and any charges, paid now or added to what
 * is owed (EP-038). The price is never an expense.
 */
export const AcquireFinancedAssetCommandSchema = commandSchema(
  'asset.acquireFinanced',
  z.strictObject({
    assetId: UuidSchema,
    debtId: UuidSchema,
    ...assetDetails,
    currency: CurrencyCodeSchema,
    /** The full purchase price: the down payment plus the financed principal. */
    priceMinor: PositiveMinorAmountSchema,
    downPayment: AssetCashSchema.nullable(),
    ...counterparty,
    dueDate: LocalDateSchema.nullable(),
    reminderDaysBefore: ReminderDaysSchema.nullable().optional(),
    debtNote: NoteSchema,
    charges: z.array(DebtChargeInputSchema).max(MAX_PURCHASE_CHARGES),
    ...occurrence,
  }),
).refine(
  (c) => c.payload.downPayment === null || c.payload.downPayment.amountMinor < c.payload.priceMinor,
  {
    message: 'something is left to pay over time',
    path: ['payload', 'downPayment'],
  },
);

/**
 * EP-117 (ADR-054): corrects a financed asset's price, changing only the financed principal (no
 * cash), its debt's correction history and the asset's cost. `expectedRepaidMinor` is the
 * principal repaid as this device saw it; a payment from another device in between sends it to
 * review (ADR-021).
 */
export const CorrectFinancedAssetCommandSchema = commandSchema(
  'asset.correctFinanced',
  z.strictObject({
    assetId: UuidSchema,
    correctionId: UuidSchema,
    priceMinor: PositiveMinorAmountSchema,
    expectedRepaidMinor: MinorAmountSchema,
    ...occurrence,
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * Fixes an acquisition: its date and its cash (wallet, amount, or none). The movement is reversed
 * and replaced (ADR-002), keeping its id. Refused while the asset is sold or closed.
 */
export const ReviseAssetCommandSchema = commandSchema(
  'asset.revise',
  z.strictObject({ assetId: UuidSchema, cash: AssetCashSchema.nullable(), ...occurrence }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Name, kind, value at acquisition, share at acquisition and note. Posts nothing (ADR-020). */
export const AnnotateAssetCommandSchema = commandSchema(
  'asset.annotate',
  z.strictObject({ assetId: UuidSchema, ...assetDetails }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * Sells an asset (an `ASSET_SELL` movement, never income, A3) or closes it with no cash (lost or
 * written off).
 */
export const DisposeAssetCommandSchema = commandSchema(
  'asset.dispose',
  z.strictObject({
    assetId: UuidSchema,
    kind: AssetDisposalKindSchema,
    sale: AssetCashSchema.nullable(),
    note: NoteSchema,
    ...occurrence,
  }),
)
  .refine((c) => c.expectedVersion !== undefined, requireExpectedVersion)
  .refine((c) => (c.payload.kind === 'sold') === (c.payload.sale !== null), {
    message: 'a sale names its cash, and only a sale',
    path: ['payload', 'sale'],
  });

/** Undoes a sale or closing: a sale's movement is reversed; the disposal stays in the history. */
export const ReopenAssetCommandSchema = commandSchema(
  'asset.reopen',
  z.strictObject({ assetId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * EP-042 part 2 details that move no money (ADR-029): the whole asset's price, the user's known
 * cost of an asset acquired without cash (0 is an explicit zero, null unknown), and depreciation.
 * Posts nothing. A command type of its own, so earlier commands keep their shape (ADR-051).
 */
export const SetAssetDetailsCommandSchema = commandSchema(
  'asset.setDetails',
  z.strictObject({
    assetId: UuidSchema,
    totalCostMinor: PositiveMinorAmountSchema.nullable(),
    historicalCostMinor: AssetValueSchema.nullable(),
    depreciation: AssetDepreciationSchema.nullable(),
  }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/**
 * Sells all of the user's remaining share (ADR-029, F2): an `ASSET_SELL` of the net proceeds,
 * never income, recording gross proceeds and selling costs. `asset.dispose` still closes an asset
 * and replays earlier sales.
 */
export const SellAllAssetCommandSchema = commandSchema(
  'asset.sellAll',
  z.strictObject({
    assetId: UuidSchema,
    sale: AssetCashSchema,
    grossMinor: PositiveMinorAmountSchema,
    sellingCostsMinor: AssetValueSchema,
    note: NoteSchema,
    ...occurrence,
  }),
)
  .refine((c) => c.expectedVersion !== undefined, requireExpectedVersion)
  .refine(
    (c) => c.payload.grossMinor - c.payload.sellingCostsMinor === c.payload.sale.amountMinor,
    { message: 'the movement is gross proceeds less selling costs', path: ['payload', 'sale'] },
  );

/**
 * Sells part of the user's share (ADR-029): an `ASSET_SELL` of the net proceeds, never income, in
 * one command with the sale record. `heldBasisPoints` is the share as the device saw it.
 */
export const SellAssetPartCommandSchema = commandSchema(
  'asset.sellPart',
  z.strictObject({
    assetId: UuidSchema,
    saleId: UuidSchema,
    basisPointsSold: z.int().min(1).max(9_999),
    heldBasisPoints: z.int().min(2).max(10_000),
    sale: AssetCashSchema,
    grossMinor: PositiveMinorAmountSchema,
    sellingCostsMinor: AssetValueSchema,
    note: NoteSchema,
    ...occurrence,
  }),
)
  .refine((c) => c.expectedVersion !== undefined, requireExpectedVersion)
  .refine((c) => c.payload.basisPointsSold < c.payload.heldBasisPoints, {
    message: 'a part sale leaves part of the share; selling all of it is asset.dispose',
    path: ['payload', 'basisPointsSold'],
  })
  .refine(
    (c) => c.payload.grossMinor - c.payload.sellingCostsMinor === c.payload.sale.amountMinor,
    { message: 'the movement is gross proceeds less selling costs', path: ['payload', 'sale'] },
  );

/** Undoes a part sale: its movement is reversed and voided; the sale stays with `undoneAt`. */
export const UndoAssetPartSaleCommandSchema = commandSchema(
  'asset.undoPartSale',
  z.strictObject({ assetId: UuidSchema, saleId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Deletes an asset with no live cash (Q1, A6); one bought with cash is sold or closed instead. */
export const VoidAssetCommandSchema = commandSchema(
  'asset.void',
  z.strictObject({ assetId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

// Gold holdings (EP-043; ADR-023, ADR-031). A holding and its trades are written only by these
// commands, each trade with its `HOLDING_BUY` or `HOLDING_SELL` movement, atomically, so the
// holding and its cash never drift apart (as assets and debts).

/** The cash of a trade: the wallet, the movement and its amount, in the wallet's currency. */
const HoldingCashSchema = z.strictObject({
  walletId: UuidSchema,
  movementId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

/** A new holding, set by its first purchase and fixed after it (ADR-031). */
const NewHoldingSchema = z.strictObject({
  name: HoldingNameSchema.nullable(),
  form: GoldFormSchema,
  purity: GoldPuritySchema,
  currency: CurrencyCodeSchema,
  note: NoteSchema,
});

const tradeFields = {
  holdingId: UuidSchema,
  tradeId: UuidSchema,
  grams: GramsSchema,
  enteredWeight: EnteredWeightSchema,
  enteredUnit: WeightUnitSchema,
  cash: HoldingCashSchema,
  conversion: TradeConversionSchema.nullable(),
  note: NoteSchema,
  ...occurrence,
};

/**
 * A purchase (ADR-031): its trade and a `HOLDING_BUY` of price, making charges, tax and fees, never
 * an expense. `holding` is given when this purchase creates the holding, and null otherwise.
 */
export const BuyHoldingCommandSchema = commandSchema(
  'holding.buy',
  z.strictObject({
    ...tradeFields,
    holding: NewHoldingSchema.nullable(),
    purchase: PurchaseAmountsSchema,
  }),
).refine(
  (c) =>
    c.payload.purchase.priceMinor +
      c.payload.purchase.makingChargesMinor +
      c.payload.purchase.taxMinor +
      c.payload.purchase.feesMinor ===
    c.payload.cash.amountMinor,
  {
    message: 'the movement is the price, charges, tax and fees together',
    path: ['payload', 'cash'],
  },
);

/**
 * A sale (ADR-031): its trade and a `HOLDING_SELL` of the net proceeds, never income. Refused
 * when, on its date or any later one, more would be sold than held.
 */
export const SellHoldingCommandSchema = commandSchema(
  'holding.sell',
  z.strictObject({ ...tradeFields, sale: SaleAmountsSchema }),
).refine(
  (c) =>
    c.payload.sale.grossMinor - c.payload.sale.sellingCostsMinor === c.payload.cash.amountMinor,
  { message: 'the movement is gross proceeds less selling costs', path: ['payload', 'cash'] },
);

/**
 * Voids a trade and reverses its movement (Q3): the correction is to void it and enter it again.
 * Refused when a later date would then hold less than was sold.
 */
export const VoidHoldingTradeCommandSchema = commandSchema(
  'holding.voidTrade',
  z.strictObject({ holdingId: UuidSchema, tradeId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** A holding's name and note. Posts nothing (ADR-020); its form, purity and currency stay. */
export const AnnotateHoldingCommandSchema = commandSchema(
  'holding.annotate',
  z.strictObject({ holdingId: UuidSchema, name: HoldingNameSchema.nullable(), note: NoteSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Deletes a holding with no live trade (Q3); its voided trades are kept. */
export const VoidHoldingCommandSchema = commandSchema(
  'holding.void',
  z.strictObject({ holdingId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

export const LedgerCommandSchema = z.discriminatedUnion('type', [
  PostOpeningCommandSchema,
  AdjustBalanceCommandSchema,
  CorrectOpeningCommandSchema,
  RecordTransactionCommandSchema,
  ReviseTransactionCommandSchema,
  AnnotateTransactionCommandSchema,
  VoidTransactionCommandSchema,
  RecordTransferCommandSchema,
  ReviseTransferCommandSchema,
  AnnotateTransferCommandSchema,
  VoidTransferCommandSchema,
  RecordMovementCommandSchema,
  ReviseMovementCommandSchema,
  VoidMovementCommandSchema,
  RecordRefundCommandSchema,
  ReviseRefundCommandSchema,
  VoidRefundCommandSchema,
  AnnotateRefundCommandSchema,
  LinkRefundCommandSchema,
  VoidTransferWithFeeRefundsCommandSchema,
  OpenDebtCommandSchema,
  ReviseDebtCommandSchema,
  AnnotateDebtCommandSchema,
  VoidDebtCommandSchema,
  SettleDebtCommandSchema,
  VoidSettlementCommandSchema,
  WriteOffDebtCommandSchema,
  ReopenDebtCommandSchema,
  CreateFinancedPurchaseCommandSchema,
  CorrectFinancedPurchaseCommandSchema,
  AddDebtChargeCommandSchema,
  VoidDebtChargeCommandSchema,
  RebateDebtChargeCommandSchema,
  SettleDebtEarlyCommandSchema,
  ReturnFinancedPurchaseCommandSchema,
  ForgiveDebtCommandSchema,
  CancelForgivenessCommandSchema,
  AddLentChargeCommandSchema,
  CorrectLentChargeCommandSchema,
  WaiveLentChargeCommandSchema,
  VoidLentChargeCommandSchema,
  ReturnLentChargeCommandSchema,
  ReturnIncomeCommandSchema,
  RecordGroupCommandSchema,
  AnnotateGroupCommandSchema,
  VoidGroupCommandSchema,
  AcquireAssetCommandSchema,
  AcquireFinancedAssetCommandSchema,
  CorrectFinancedAssetCommandSchema,
  ReviseAssetCommandSchema,
  AnnotateAssetCommandSchema,
  DisposeAssetCommandSchema,
  ReopenAssetCommandSchema,
  VoidAssetCommandSchema,
  SetAssetDetailsCommandSchema,
  SellAllAssetCommandSchema,
  SellAssetPartCommandSchema,
  UndoAssetPartSaleCommandSchema,
  BuyHoldingCommandSchema,
  SellHoldingCommandSchema,
  VoidHoldingTradeCommandSchema,
  AnnotateHoldingCommandSchema,
  VoidHoldingCommandSchema,
]);

export type PostOpeningCommand = z.infer<typeof PostOpeningCommandSchema>;
export type AdjustBalanceCommand = z.infer<typeof AdjustBalanceCommandSchema>;
export type CorrectOpeningCommand = z.infer<typeof CorrectOpeningCommandSchema>;
export type RecordTransactionCommand = z.infer<typeof RecordTransactionCommandSchema>;
export type ReviseTransactionCommand = z.infer<typeof ReviseTransactionCommandSchema>;
export type AnnotateTransactionCommand = z.infer<typeof AnnotateTransactionCommandSchema>;
export type VoidTransactionCommand = z.infer<typeof VoidTransactionCommandSchema>;
export type RecordTransferCommand = z.infer<typeof RecordTransferCommandSchema>;
export type ReviseTransferCommand = z.infer<typeof ReviseTransferCommandSchema>;
export type AnnotateTransferCommand = z.infer<typeof AnnotateTransferCommandSchema>;
export type VoidTransferCommand = z.infer<typeof VoidTransferCommandSchema>;
export type RecordMovementCommand = z.infer<typeof RecordMovementCommandSchema>;
export type ReviseMovementCommand = z.infer<typeof ReviseMovementCommandSchema>;
export type VoidMovementCommand = z.infer<typeof VoidMovementCommandSchema>;
export type RecordRefundCommand = z.infer<typeof RecordRefundCommandSchema>;
export type ReviseRefundCommand = z.infer<typeof ReviseRefundCommandSchema>;
export type VoidRefundCommand = z.infer<typeof VoidRefundCommandSchema>;
export type AnnotateRefundCommand = z.infer<typeof AnnotateRefundCommandSchema>;
export type LinkRefundCommand = z.infer<typeof LinkRefundCommandSchema>;
export type VoidTransferWithFeeRefundsCommand = z.infer<
  typeof VoidTransferWithFeeRefundsCommandSchema
>;
export type OpenDebtCommand = z.infer<typeof OpenDebtCommandSchema>;
export type ReviseDebtCommand = z.infer<typeof ReviseDebtCommandSchema>;
export type AnnotateDebtCommand = z.infer<typeof AnnotateDebtCommandSchema>;
export type VoidDebtCommand = z.infer<typeof VoidDebtCommandSchema>;
export type SettleDebtCommand = z.infer<typeof SettleDebtCommandSchema>;
export type VoidSettlementCommand = z.infer<typeof VoidSettlementCommandSchema>;
export type WriteOffDebtCommand = z.infer<typeof WriteOffDebtCommandSchema>;
export type ReopenDebtCommand = z.infer<typeof ReopenDebtCommandSchema>;
export type CreateFinancedPurchaseCommand = z.infer<typeof CreateFinancedPurchaseCommandSchema>;
export type CorrectFinancedPurchaseCommand = z.infer<typeof CorrectFinancedPurchaseCommandSchema>;
export type AddDebtChargeCommand = z.infer<typeof AddDebtChargeCommandSchema>;
export type VoidDebtChargeCommand = z.infer<typeof VoidDebtChargeCommandSchema>;
export type RebateDebtChargeCommand = z.infer<typeof RebateDebtChargeCommandSchema>;
export type SettleDebtEarlyCommand = z.infer<typeof SettleDebtEarlyCommandSchema>;
export type ReturnFinancedPurchaseCommand = z.infer<typeof ReturnFinancedPurchaseCommandSchema>;
export type ForgiveDebtCommand = z.infer<typeof ForgiveDebtCommandSchema>;
export type CancelForgivenessCommand = z.infer<typeof CancelForgivenessCommandSchema>;
export type AddLentChargeCommand = z.infer<typeof AddLentChargeCommandSchema>;
export type CorrectLentChargeCommand = z.infer<typeof CorrectLentChargeCommandSchema>;
export type WaiveLentChargeCommand = z.infer<typeof WaiveLentChargeCommandSchema>;
export type VoidLentChargeCommand = z.infer<typeof VoidLentChargeCommandSchema>;
export type ReturnLentChargeCommand = z.infer<typeof ReturnLentChargeCommandSchema>;
export type LentChargeReturnInput = ReturnLentChargeCommand['payload'];
export type ReturnIncomeCommand = z.infer<typeof ReturnIncomeCommandSchema>;
export type IncomeReturnInput = ReturnIncomeCommand['payload'];
export type FinancedReturnInput = ReturnFinancedPurchaseCommand['payload'];
export type DebtChargeInput = z.infer<typeof DebtChargeInputSchema>;
export type DebtInterestInput = z.infer<typeof DebtInterestSchema>;
export type FinancedPurchaseInput = CreateFinancedPurchaseCommand['payload'];
export type EarlySettlementInput = SettleDebtEarlyCommand['payload'];
export type DebtInput = OpenDebtCommand['payload'];
export type DebtPaymentInput = SettleDebtCommand['payload'];
export type LedgerCommand = z.infer<typeof LedgerCommandSchema>;
export type RecordGroupCommand = z.infer<typeof RecordGroupCommandSchema>;
export type AnnotateGroupCommand = z.infer<typeof AnnotateGroupCommandSchema>;
export type VoidGroupCommand = z.infer<typeof VoidGroupCommandSchema>;
export type GroupInput = RecordGroupCommand['payload'];
export type AcquireAssetCommand = z.infer<typeof AcquireAssetCommandSchema>;
export type AcquireFinancedAssetCommand = z.infer<typeof AcquireFinancedAssetCommandSchema>;
export type CorrectFinancedAssetCommand = z.infer<typeof CorrectFinancedAssetCommandSchema>;
export type ReviseAssetCommand = z.infer<typeof ReviseAssetCommandSchema>;
export type AnnotateAssetCommand = z.infer<typeof AnnotateAssetCommandSchema>;
export type DisposeAssetCommand = z.infer<typeof DisposeAssetCommandSchema>;
export type ReopenAssetCommand = z.infer<typeof ReopenAssetCommandSchema>;
export type VoidAssetCommand = z.infer<typeof VoidAssetCommandSchema>;
export type SetAssetDetailsCommand = z.infer<typeof SetAssetDetailsCommandSchema>;
export type SellAllAssetCommand = z.infer<typeof SellAllAssetCommandSchema>;
export type AssetDetailsInput = SetAssetDetailsCommand['payload'];
export type AssetSaleInput = SellAllAssetCommand['payload'];
export type SellAssetPartCommand = z.infer<typeof SellAssetPartCommandSchema>;
export type UndoAssetPartSaleCommand = z.infer<typeof UndoAssetPartSaleCommandSchema>;
export type AssetPartSaleInput = SellAssetPartCommand['payload'];
export type AssetAcquisitionInput = AcquireAssetCommand['payload'];
export type AssetRevision = ReviseAssetCommand['payload'];
export type AssetAnnotation = AnnotateAssetCommand['payload'];
export type AssetDisposalInput = DisposeAssetCommand['payload'];
export type AssetCashInput = z.infer<typeof AssetCashSchema>;
export type BuyHoldingCommand = z.infer<typeof BuyHoldingCommandSchema>;
export type SellHoldingCommand = z.infer<typeof SellHoldingCommandSchema>;
export type VoidHoldingTradeCommand = z.infer<typeof VoidHoldingTradeCommandSchema>;
export type AnnotateHoldingCommand = z.infer<typeof AnnotateHoldingCommandSchema>;
export type VoidHoldingCommand = z.infer<typeof VoidHoldingCommandSchema>;
export type HoldingBuyInput = BuyHoldingCommand['payload'];
export type HoldingSellInput = SellHoldingCommand['payload'];
export type HoldingCashInput = z.infer<typeof HoldingCashSchema>;
export type NewHoldingInput = z.infer<typeof NewHoldingSchema>;
export type GroupAnnotation = AnnotateGroupCommand['payload'];
export type TransactionInput = RecordTransactionCommand['payload'];
export type TransferInput = RecordTransferCommand['payload'];
export type MovementInput = RecordMovementCommand['payload'];
export type RefundInput = RecordRefundCommand['payload'];
export type RefundLink = LinkRefundCommand['payload'];
export type RefundAnnotation = AnnotateRefundCommand['payload'];
export type TransactionAnnotation = AnnotateTransactionCommand['payload'];
export type TransferAnnotation = AnnotateTransferCommand['payload'];
