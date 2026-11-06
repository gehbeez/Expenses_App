import { z } from 'zod';
import { commandSchema } from './commands.ts';
import {
  NoteSchema,
  PrioritySchema,
  TransactionKindSchema,
  TransactionOriginSchema,
} from './entities/transaction.ts';
import { MovementPurposeSchema } from './entities/ledgerEntry.ts';
import { MovementSubjectSchema } from './entities/movement.ts';
import { occurrence } from './entities/occurrence.ts';
import {
  DecimalRateSchema,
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
 * never posts a ledger entry. Sends the full values of the three fields.
 */
export const AnnotateTransactionCommandSchema = commandSchema(
  'transaction.annotate',
  z.strictObject({
    transactionId: UuidSchema,
    categoryId: UuidSchema.nullable(),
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
export type LedgerCommand = z.infer<typeof LedgerCommandSchema>;
export type TransactionInput = RecordTransactionCommand['payload'];
export type TransferInput = RecordTransferCommand['payload'];
export type MovementInput = RecordMovementCommand['payload'];
export type TransactionAnnotation = AnnotateTransactionCommand['payload'];
export type TransferAnnotation = AnnotateTransferCommand['payload'];
