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
import { CounterpartyNameSchema, DebtDirectionSchema } from './entities/debt.ts';
import { occurrence } from './entities/occurrence.ts';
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
    movementId: UuidSchema,
    principalMinor: PositiveMinorAmountSchema,
    interest: DebtInterestSchema.nullable(),
    excess: DebtExcessSchema.nullable(),
    note: NoteSchema,
    ...occurrence,
  }),
);

/** Reverses a payment's movement and interest together; the debt is owed again (ADR-021). */
export const VoidSettlementCommandSchema = commandSchema(
  'debt.voidSettlement',
  z.strictObject({ settlementId: UuidSchema }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Closes what is still owed with no wallet effect (ADR-004, Batch 6 D8). */
export const WriteOffDebtCommandSchema = commandSchema(
  'debt.writeOff',
  z.strictObject({ debtId: UuidSchema, ...occurrence }),
).refine((c) => c.expectedVersion !== undefined, requireExpectedVersion);

/** Undoes a write-off. */
export const ReopenDebtCommandSchema = commandSchema(
  'debt.reopen',
  z.strictObject({ debtId: UuidSchema }),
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
export type DebtInput = OpenDebtCommand['payload'];
export type DebtPaymentInput = SettleDebtCommand['payload'];
export type LedgerCommand = z.infer<typeof LedgerCommandSchema>;
export type TransactionInput = RecordTransactionCommand['payload'];
export type TransferInput = RecordTransferCommand['payload'];
export type MovementInput = RecordMovementCommand['payload'];
export type RefundInput = RecordRefundCommand['payload'];
export type RefundLink = LinkRefundCommand['payload'];
export type RefundAnnotation = AnnotateRefundCommand['payload'];
export type TransactionAnnotation = AnnotateTransactionCommand['payload'];
export type TransferAnnotation = AnnotateTransferCommand['payload'];
