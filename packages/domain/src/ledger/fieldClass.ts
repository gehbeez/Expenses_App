// Field classes of ADR-020: what an edit changed decides what it does to the ledger.
import type {
  EarlierValues,
  Transaction,
  TransactionAnnotation,
  TransactionInput,
  Refund,
  RefundInput,
  Transfer,
  TransferAnnotation,
  TransferInput,
} from '@expense-planner/contracts';
import { sameAllocations } from '../allocations.ts';

/** `system` fields are not edited: the engine sets them. */
export type FieldClass = 'ledger' | 'category' | 'metadata' | 'system';

/** Result of comparing an edit with the stored record. */
export type ChangeClass = 'none' | 'metadata' | 'ledger';

/** Every field must have a class: a new field does not compile until it gets one. */
export const TRANSACTION_FIELD_CLASSES: Record<keyof Transaction, FieldClass> = {
  id: 'system',
  ownerId: 'system',
  createdAt: 'system',
  updatedAt: 'system',
  schemaVersion: 'system',
  version: 'system',
  deletedAt: 'system',
  deviceId: 'system',
  status: 'system',
  transferId: 'system',
  origin: 'system',
  settlementId: 'system',
  // EP-038: set by the debt's commands only.
  financedByDebtId: 'system',
  debtCharge: 'system',
  // EP-017: set by the group commands only (ADR-052).
  groupId: 'system',
  kind: 'ledger',
  walletId: 'ledger',
  amountMinor: 'ledger',
  currency: 'ledger',
  occurredAt: 'ledger',
  occurredTz: 'ledger',
  occurredLocalDate: 'ledger',
  affectsBalance: 'ledger',
  inReports: 'ledger',
  categoryId: 'category',
  // EP-048: compared line by line in `changeClass`, not by reference.
  allocations: 'category',
  note: 'metadata',
  priority: 'metadata',
};

export const TRANSFER_FIELD_CLASSES: Record<keyof Transfer, FieldClass> = {
  id: 'system',
  ownerId: 'system',
  createdAt: 'system',
  updatedAt: 'system',
  schemaVersion: 'system',
  version: 'system',
  deletedAt: 'system',
  deviceId: 'system',
  status: 'system',
  sourceWalletId: 'ledger',
  destinationWalletId: 'ledger',
  sourceAmountMinor: 'ledger',
  sourceCurrency: 'ledger',
  destinationAmountMinor: 'ledger',
  destinationCurrency: 'ledger',
  rate: 'ledger',
  occurredAt: 'ledger',
  occurredTz: 'ledger',
  occurredLocalDate: 'ledger',
  note: 'metadata',
};

/** ADR-039: refunds follow ADR-020's classes. The link changes only through `refund.link`. */
export const REFUND_FIELD_CLASSES: Record<keyof Refund, FieldClass> = {
  id: 'system',
  ownerId: 'system',
  createdAt: 'system',
  updatedAt: 'system',
  schemaVersion: 'system',
  version: 'system',
  deletedAt: 'system',
  deviceId: 'system',
  status: 'system',
  originalTransactionId: 'system',
  // ADR-048: set by the Return of a financed purchase only.
  againstDebtId: 'system',
  returnGroupId: 'system',
  // ADR-049: an income return changes only by being voided.
  returnsIncome: 'system',
  chargeId: 'system',
  parts: 'ledger',
  // ADR-050: a return of split income's lines change only by voiding it.
  returnLines: 'ledger',
  currency: 'system',
  appliedCurrency: 'system',
  affectsBalance: 'system',
  inReports: 'system',
  walletId: 'ledger',
  amountMinor: 'ledger',
  appliedAmountMinor: 'ledger',
  rate: 'ledger',
  rateDate: 'ledger',
  occurredAt: 'ledger',
  occurredTz: 'ledger',
  occurredLocalDate: 'ledger',
  categoryId: 'category',
  note: 'metadata',
};

function classOf(
  classes: Readonly<Record<string, FieldClass>>,
  before: object,
  input: object,
): ChangeClass {
  const was = before as Record<string, unknown>;
  const now = input as Record<string, unknown>;
  let result: ChangeClass = 'none';
  for (const [field, fieldClass] of Object.entries(classes)) {
    if (fieldClass === 'system' || field === 'allocations') continue;
    if (!(field in now) || was[field] === now[field]) continue;
    if (fieldClass === 'ledger') return 'ledger';
    result = 'metadata';
  }
  return result;
}

/** What an edit of a transaction changes: nothing, only category or metadata, or the ledger. */
export function changeClass(before: Transaction, input: TransactionInput): ChangeClass {
  const result = classOf(TRANSACTION_FIELD_CLASSES, before, input);
  if (result === 'none' && !sameAllocations(before.allocations, input.allocations)) {
    return 'metadata';
  }
  return result;
}

/** The same for a transfer. Its fee is a ledger field (ADR-020), held on its own record. */
export function transferChangeClass(
  before: Transfer,
  fee: Pick<Transaction, 'amountMinor' | 'categoryId'> | null,
  input: TransferInput,
): ChangeClass {
  const sameFee =
    fee === null || input.fee === null
      ? fee === input.fee
      : fee.amountMinor === input.fee.amountMinor && fee.categoryId === input.fee.categoryId;
  return sameFee ? classOf(TRANSFER_FIELD_CLASSES, before, input) : 'ledger';
}

/**
 * The same for a refund. A form for a same-currency refund sends no applied amount (null): the
 * ledger takes the wallet amount, so null there is not a change.
 */
export function refundChangeClass(before: Refund, input: RefundInput): ChangeClass {
  const now =
    input.appliedAmountMinor === null
      ? { ...input, appliedAmountMinor: before.appliedAmountMinor }
      : input;
  return classOf(REFUND_FIELD_CLASSES, before, now);
}

/**
 * The earlier values of the category and metadata fields an edit changes (OD-40). Earlier split
 * lines are not kept (EP-048): an older app could not read a revision holding them, and stops
 * syncing on a row it cannot read. A change between single and split keeps the single category.
 */
export function earlierTransactionValues(
  before: Transaction,
  after: Pick<TransactionAnnotation, 'categoryId' | 'note' | 'priority'>,
): EarlierValues {
  return {
    ...(before.categoryId === after.categoryId ? {} : { categoryId: before.categoryId }),
    ...(before.note === after.note ? {} : { note: before.note }),
    ...(before.priority === after.priority ? {} : { priority: before.priority }),
  };
}

export function earlierTransferValues(
  before: Transfer,
  after: Pick<TransferAnnotation, 'note'>,
): EarlierValues {
  return before.note === after.note ? {} : { note: before.note };
}
