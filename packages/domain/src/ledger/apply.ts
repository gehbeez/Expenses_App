// Ledger posting engine (EP-006): applies one ledger command to a LedgerState and
// returns the new state. Pure and deterministic given the injected IdGenerator: all
// timestamps come from the command. Rules: ADR-001 (money), ADR-002 (opening, flags,
// reversals), ADR-003 (transfers and fees), ADR-007 (idempotency, versions), ADR-019 (movements),
// ADR-020 (category and metadata changes post nothing), ADR-025 (refunds).
import type {
  AdjustBalanceCommand,
  AnnotateDebtCommand,
  Debt,
  DebtSettlement,
  OpenDebtCommand,
  ReopenDebtCommand,
  ReviseDebtCommand,
  SettleDebtCommand,
  VoidDebtCommand,
  VoidSettlementCommand,
  WriteOffDebtCommand,
  AdjustmentKind,
  AnnotateTransactionCommand,
  AnnotateTransferCommand,
  AnnotateRefundCommand,
  LinkRefundCommand,
  EarlierValues,
  CorrectOpeningCommand,
  LedgerCommand,
  LedgerEntry,
  LedgerEntryType,
  LedgerSourceType,
  MinorAmount,
  Movement,
  MovementInput,
  MovementPurpose,
  PostOpeningCommand,
  RecordMovementCommand,
  RecordRefundCommand,
  RecordRevision,
  Refund,
  RefundInput,
  ReviseRefundCommand,
  RecordTransactionCommand,
  RecordTransferCommand,
  ReviseMovementCommand,
  ReviseTransactionCommand,
  ReviseTransferCommand,
  Transaction,
  TransactionInput,
  Transfer,
  TransferInput,
  Uuid,
  VoidMovementCommand,
  VoidRefundCommand,
  VoidTransferWithFeeRefundsCommand,
  VoidTransactionCommand,
  VoidTransferCommand,
  Wallet,
} from '@expense-planner/contracts';
import { checkAllocations, sameAllocations, transactionSchemaVersion } from '../allocations.ts';
import { outstandingOf } from '../debts.ts';
import { DomainError } from '../errors.ts';
import { checkedAdd, checkedSubtract } from '../money.ts';
import type { IdGenerator } from '../ports.ts';
import { activeEntries, openingBalance, walletBalance } from './balance.ts';
import { earlierTransactionValues, earlierTransferValues } from './fieldClass.ts';
import { fingerprint } from './fingerprint.ts';
import type { ApplyResult, LedgerState, LedgerSuccess, NegativeBalanceWarning } from './state.ts';

const SCHEMA_VERSION = 1;
// Transaction records are version 2 from EP-010 (priority), 3 when split (EP-048): see
// `transactionSchemaVersion`.
/** Ledger entries with a movement type are version 2 (ADR-018); older entries stay version 1. */
const MOVEMENT_ENTRY_SCHEMA_VERSION = 2;

/** Ledger entries with the refund type are version 3 (ADR-018); older entries keep theirs. */
const REFUND_ENTRY_SCHEMA_VERSION = 3;

const MOVEMENT_INFLOWS: ReadonlySet<MovementPurpose> = new Set([
  'DEBT_BORROW',
  'DEBT_REPAYMENT_IN',
  'ASSET_SELL',
  'HOLDING_SELL',
]);

/** Signed effect of a movement on its wallet: direction comes only from the purpose (ADR-019). */
export function movementDelta(purpose: MovementPurpose, amountMinor: MinorAmount): MinorAmount {
  return MOVEMENT_INFLOWS.has(purpose) ? amountMinor : checkedSubtract(0, amountMinor);
}

interface Draft {
  entries: LedgerEntry[];
  transactions: Transaction[];
  transfers: Transfer[];
  movements: Movement[];
  refunds: Refund[];
  debts: Debt[];
  debtSettlements: DebtSettlement[];
  revisions: RecordRevision[];
  wallets: Set<Uuid>;
}

interface EntryFields {
  deltaMinor: number;
  schemaVersion?: number;
  entryType: LedgerEntryType;
  sourceType: LedgerSourceType;
  sourceId: Uuid;
  affectsBalance: boolean;
  inReports: boolean;
  /** ADJUSTMENT entries only (EP-009). */
  adjustmentKind?: AdjustmentKind;
  occurredAt: string;
  occurredTz: string;
  occurredLocalDate: string;
}

class Posting {
  readonly draft: Draft = {
    entries: [],
    transactions: [],
    transfers: [],
    movements: [],
    refunds: [],
    debts: [],
    debtSettlements: [],
    revisions: [],
    wallets: new Set(),
  };

  constructor(
    private readonly state: LedgerState,
    private readonly command: LedgerCommand,
    private readonly ids: IdGenerator,
  ) {}

  wallet(id: Uuid): Wallet {
    const wallet = this.state.wallets.get(id);
    if (!wallet || wallet.deletedAt !== null) {
      throw new DomainError('NOT_FOUND', `wallet ${id} not found`);
    }
    return wallet;
  }

  /** New postings need an active wallet; reversals do not. */
  activeWallet(id: Uuid): Wallet {
    const wallet = this.wallet(id);
    if (wallet.archivedAt !== null) {
      throw new DomainError('VALIDATION_ERROR', `wallet ${id} is archived`);
    }
    return wallet;
  }

  checkVersion(current: number): void {
    const expected = this.command.expectedVersion;
    if (expected === undefined) {
      throw new DomainError('VALIDATION_ERROR', 'expectedVersion is required');
    }
    if (expected !== current) {
      throw new DomainError('VERSION_CONFLICT', `expected version ${expected}, found ${current}`);
    }
  }

  post(wallet: Wallet, fields: EntryFields): void {
    this.draft.entries.push({
      id: this.ids.newId(),
      ownerId: wallet.ownerId,
      createdAt: this.command.issuedAt,
      schemaVersion: SCHEMA_VERSION,
      deviceId: this.command.deviceId,
      walletId: wallet.id,
      currency: wallet.currency,
      reversesEntryId: null,
      ...fields,
    });
    this.draft.wallets.add(wallet.id);
  }

  /** Cancels every active entry of a record. Reversals keep the original date and flags. */
  reverse(sourceId: Uuid): void {
    for (const entry of activeEntries(this.state.entries, sourceId)) {
      this.draft.entries.push({
        ...entry,
        id: this.ids.newId(),
        createdAt: this.command.issuedAt,
        deviceId: this.command.deviceId,
        deltaMinor: checkedSubtract(0, entry.deltaMinor),
        entryType: 'REVERSAL',
        reversesEntryId: entry.id,
      });
      this.draft.wallets.add(entry.walletId);
    }
  }

  transactionRecord(
    input: TransactionInput,
    wallet: Wallet,
    previous: Transaction | undefined,
    transferId: Uuid | null,
  ): Transaction {
    if (input.priority !== null && input.kind !== 'expense') {
      throw new DomainError('VALIDATION_ERROR', 'only expenses have a priority (FR-003)');
    }
    checkAllocations(input);
    // Set once at creation, then kept through every change (ADR-020).
    const origin = previous ? previous.origin : input.origin;
    return {
      id: input.transactionId,
      ownerId: wallet.ownerId,
      createdAt: previous?.createdAt ?? this.command.issuedAt,
      updatedAt: this.command.issuedAt,
      schemaVersion: transactionSchemaVersion(input),
      version: previous ? previous.version + 1 : 0,
      deletedAt: null,
      deviceId: this.command.deviceId,
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
      kind: input.kind,
      walletId: wallet.id,
      categoryId: input.categoryId,
      amountMinor: input.amountMinor,
      currency: wallet.currency,
      note: input.note,
      priority: input.priority,
      affectsBalance: input.affectsBalance,
      inReports: input.inReports,
      status: 'posted',
      transferId,
      ...(origin === undefined ? {} : { origin }),
      ...(input.allocations === undefined ? {} : { allocations: input.allocations }),
    };
  }

  postTransaction(transaction: Transaction, wallet: Wallet): void {
    const amount = transaction.amountMinor;
    this.post(wallet, {
      deltaMinor: transaction.kind === 'income' ? amount : checkedSubtract(0, amount),
      entryType: 'POSTING',
      sourceType: 'transaction',
      sourceId: transaction.id,
      affectsBalance: transaction.affectsBalance,
      inReports: transaction.inReports,
      occurredAt: transaction.occurredAt,
      occurredTz: transaction.occurredTz,
      occurredLocalDate: transaction.occurredLocalDate,
    });
    this.draft.transactions.push(transaction);
  }

  voided<T extends Transaction | Transfer | Movement | Refund | Debt | DebtSettlement>(
    record: T,
  ): T {
    return {
      ...record,
      status: 'void',
      version: record.version + 1,
      updatedAt: this.command.issuedAt,
      deviceId: this.command.deviceId,
    };
  }

  /** Records a category or metadata change. Nothing is added when nothing changed (OD-40). */
  revision(
    recordType: RecordRevision['recordType'],
    record: Pick<Transaction, 'id' | 'ownerId' | 'version'>,
    earlier: EarlierValues,
  ): void {
    if (Object.keys(earlier).length === 0) return;
    this.draft.revisions.push({
      id: this.ids.newId(),
      ownerId: record.ownerId,
      createdAt: this.command.issuedAt,
      schemaVersion: SCHEMA_VERSION,
      deviceId: this.command.deviceId,
      recordType,
      recordId: record.id,
      version: record.version,
      earlier,
    });
  }

  /** Builds and posts a movement: one entry that is never income or expense (ADR-019). */
  postMovement(input: MovementInput, previous: Movement | undefined): void {
    const wallet = this.activeWallet(input.walletId);
    const movement: Movement = {
      id: input.movementId,
      ownerId: wallet.ownerId,
      createdAt: previous?.createdAt ?? this.command.issuedAt,
      updatedAt: this.command.issuedAt,
      schemaVersion: 1,
      version: previous ? previous.version + 1 : 0,
      deletedAt: null,
      deviceId: this.command.deviceId,
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
      walletId: wallet.id,
      purpose: input.purpose,
      amountMinor: input.amountMinor,
      currency: wallet.currency,
      subject: input.subject,
      note: input.note,
      status: 'posted',
    };
    this.post(wallet, {
      schemaVersion: MOVEMENT_ENTRY_SCHEMA_VERSION,
      deltaMinor: movementDelta(input.purpose, input.amountMinor),
      entryType: input.purpose,
      sourceType: 'movement',
      sourceId: movement.id,
      affectsBalance: true,
      inReports: false,
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
    });
    this.draft.movements.push(movement);
  }

  /**
   * Builds and posts a refund: one entry that adds the cash to the wallet. The original and its
   * entries never change (ADR-025).
   */
  postRefund(input: RefundInput, previous: Refund | undefined, original: Transaction | null): void {
    const wallet = this.activeWallet(input.walletId);
    if (original && original.ownerId !== wallet.ownerId) {
      throw new DomainError('FORBIDDEN', 'the refund and its original have different owners');
    }
    // A rate means nothing within one currency.
    if (input.rate !== null && wallet.currency === (original?.currency ?? wallet.currency)) {
      throw refundError('appliedMismatch');
    }
    const applied = original
      ? appliedOf(input, wallet.currency, original.currency)
      : unlinkedApplied(input);
    if (original) checkAgainstOriginal(this.state, input, applied, original);
    const affectsBalance = original ? original.affectsBalance : true;
    const inReports = original ? original.inReports : true;
    const refund: Refund = {
      id: input.refundId,
      ownerId: wallet.ownerId,
      createdAt: previous?.createdAt ?? this.command.issuedAt,
      updatedAt: this.command.issuedAt,
      schemaVersion: 1,
      version: previous ? previous.version + 1 : 0,
      deletedAt: null,
      deviceId: this.command.deviceId,
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
      walletId: wallet.id,
      amountMinor: input.amountMinor,
      currency: wallet.currency,
      appliedAmountMinor: applied,
      appliedCurrency: original ? original.currency : wallet.currency,
      rate: input.rate,
      rateDate: input.rateDate,
      originalTransactionId: original ? original.id : null,
      categoryId: original ? null : input.categoryId,
      note: input.note,
      affectsBalance,
      inReports,
      status: 'posted',
    };
    this.post(wallet, {
      schemaVersion: REFUND_ENTRY_SCHEMA_VERSION,
      deltaMinor: input.amountMinor,
      entryType: 'REFUND',
      sourceType: 'refund',
      sourceId: refund.id,
      affectsBalance,
      inReports,
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
    });
    this.draft.refunds.push(refund);
  }

  /** Builds and posts a transfer: two legs that are never income or expense (ADR-003). */
  postTransfer(input: TransferInput, previous: Transfer | undefined): Transfer {
    const source = this.activeWallet(input.sourceWalletId);
    const destination = this.activeWallet(input.destinationWalletId);
    if (source.id === destination.id) {
      throw new DomainError('VALIDATION_ERROR', 'source and destination wallets must differ');
    }
    if (source.ownerId !== destination.ownerId) {
      throw new DomainError('FORBIDDEN', 'wallets belong to different owners');
    }
    if (
      source.currency === destination.currency &&
      input.sourceAmountMinor !== input.destinationAmountMinor
    ) {
      throw new DomainError('VALIDATION_ERROR', 'same-currency transfer legs must be equal');
    }
    const transfer: Transfer = {
      id: input.transferId,
      ownerId: source.ownerId,
      createdAt: previous?.createdAt ?? this.command.issuedAt,
      updatedAt: this.command.issuedAt,
      schemaVersion: SCHEMA_VERSION,
      version: previous ? previous.version + 1 : 0,
      deletedAt: null,
      deviceId: this.command.deviceId,
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
      sourceWalletId: source.id,
      destinationWalletId: destination.id,
      sourceAmountMinor: input.sourceAmountMinor,
      sourceCurrency: source.currency,
      destinationAmountMinor: input.destinationAmountMinor,
      destinationCurrency: destination.currency,
      rate: input.rate,
      note: input.note,
      status: 'posted',
    };
    const leg = { entryType: 'POSTING', sourceType: 'transfer', sourceId: transfer.id } as const;
    const flags = { affectsBalance: true, inReports: false };
    const when = {
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
    };
    this.post(source, {
      ...leg,
      ...flags,
      ...when,
      deltaMinor: checkedSubtract(0, input.sourceAmountMinor),
    });
    this.post(destination, { ...leg, ...flags, ...when, deltaMinor: input.destinationAmountMinor });
    this.draft.transfers.push(transfer);
    return transfer;
  }

  /** Records, revises or voids the fee expense that belongs to a transfer (ADR-003). */
  settleFee(transfer: Transfer, input: TransferInput | null): void {
    const oldFee = [...this.state.transactions.values()].find(
      (t) => t.transferId === transfer.id && t.status === 'posted',
    );
    const fee = input?.fee ?? null;
    if (oldFee) this.reverse(oldFee.id);
    if (oldFee && fee?.transactionId !== oldFee.id) {
      this.draft.transactions.push(this.voided(oldFee));
    }
    if (!input || !fee) return;
    if (fee.transactionId !== oldFee?.id && this.state.transactions.has(fee.transactionId)) {
      throw new DomainError('VALIDATION_ERROR', `transaction ${fee.transactionId} already exists`);
    }
    const source = this.activeWallet(transfer.sourceWalletId);
    const feeInput: TransactionInput = {
      transactionId: fee.transactionId,
      kind: 'expense',
      walletId: source.id,
      categoryId: fee.categoryId,
      amountMinor: fee.amountMinor,
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      occurredAt: input.occurredAt,
      occurredTz: input.occurredTz,
      occurredLocalDate: input.occurredLocalDate,
    };
    const previous = fee.transactionId === oldFee?.id ? oldFee : undefined;
    this.postTransaction(this.transactionRecord(feeInput, source, previous, transfer.id), source);
  }
}

/** Every rejection names its problem, so the application can show the right message. */
function refundError(problem: string): DomainError {
  return new DomainError('VALIDATION_ERROR', `refund:${problem}`);
}

/** Active refunds of an expense, optionally leaving out one being revised. */
function activeRefundsOf(state: LedgerState, originalId: Uuid, except?: Uuid): Refund[] {
  return [...state.refunds.values()].filter(
    (r) => r.originalTransactionId === originalId && r.status === 'posted' && r.id !== except,
  );
}

/** The amount a linked refund applies: stored amounts are authoritative, never inferred. */
function appliedOf(
  amounts: Pick<RefundInput, 'amountMinor' | 'appliedAmountMinor'>,
  walletCurrency: string,
  originalCurrency: string,
): MinorAmount {
  if (walletCurrency !== originalCurrency) {
    if (amounts.appliedAmountMinor === null) throw refundError('amountOrRateNeeded');
    return amounts.appliedAmountMinor;
  }
  if (amounts.appliedAmountMinor !== null && amounts.appliedAmountMinor !== amounts.amountMinor) {
    throw refundError('appliedMismatch');
  }
  return amounts.amountMinor;
}

function unlinkedApplied(input: RefundInput): MinorAmount {
  if (input.categoryId === null) throw refundError('categoryRules');
  if (input.appliedAmountMinor !== null && input.appliedAmountMinor !== input.amountMinor) {
    throw refundError('appliedMismatch');
  }
  return input.amountMinor;
}

/** A posted expense, a transfer fee included. Income, transfers and movements are not refundable. */
function refundableOriginal(state: LedgerState, id: Uuid): Transaction {
  const original = state.transactions.get(id);
  if (!original || original.kind !== 'expense' || original.status !== 'posted') {
    throw refundError('originalNotExpense');
  }
  return original;
}

/** ADR-025 and INV-D20: never before the original, and never more than the original in total. */
function checkAgainstOriginal(
  state: LedgerState,
  refund: { refundId: Uuid; occurredLocalDate: string },
  applied: MinorAmount,
  original: Transaction,
): void {
  if (refund.occurredLocalDate < original.occurredLocalDate) throw refundError('beforeOriginal');
  const others = activeRefundsOf(state, original.id, refund.refundId);
  const total = others.reduce((sum, r) => checkedAdd(sum, r.appliedAmountMinor), applied);
  if (total > original.amountMinor) throw refundError('overCap');
}

/**
 * ADR-025: while refunds are active, the original keeps its kind and flags, its amount stays at
 * or above the refunded total, and it is not dated after its earliest refund.
 */
function checkOriginalChange(
  refunds: readonly Refund[],
  existing: Transaction,
  next: Pick<
    TransactionInput,
    'kind' | 'amountMinor' | 'affectsBalance' | 'inReports' | 'occurredLocalDate'
  >,
): void {
  if (refunds.length === 0) return;
  const total = refunds.reduce((sum, r) => checkedAdd(sum, r.appliedAmountMinor), 0);
  if (
    next.kind !== existing.kind ||
    next.affectsBalance !== existing.affectsBalance ||
    next.inReports !== existing.inReports ||
    next.amountMinor < total ||
    refunds.some((r) => next.occurredLocalDate > r.occurredLocalDate)
  ) {
    throw refundError('originalProtected');
  }
}

function feeOf(state: LedgerState, transferId: Uuid): Transaction | undefined {
  return [...state.transactions.values()].find(
    (t) => t.transferId === transferId && t.status === 'posted',
  );
}

function postOpening(p: Posting, state: LedgerState, c: PostOpeningCommand): void {
  const wallet = p.activeWallet(c.payload.walletId);
  if (state.entries.some((e) => e.walletId === wallet.id && e.entryType === 'OPENING')) {
    throw new DomainError('VALIDATION_ERROR', `wallet ${wallet.id} already has an opening entry`);
  }
  // Posted even for 0, so every wallet has exactly one OPENING entry (product owner, 2026-11-02).
  p.post(wallet, {
    deltaMinor: c.payload.amountMinor,
    entryType: 'OPENING',
    sourceType: 'wallet',
    sourceId: wallet.id,
    affectsBalance: true,
    inReports: false,
    occurredAt: c.payload.occurredAt,
    occurredTz: c.payload.occurredTz,
    occurredLocalDate: c.payload.occurredLocalDate,
  });
}

/** A wallet's balance before this command. */
function balanceBefore(state: LedgerState, walletId: Uuid): MinorAmount {
  return state.walletBalances
    ? (state.walletBalances.get(walletId) ?? 0)
    : walletBalance(state.entries, walletId);
}

function adjustBalance(p: Posting, state: LedgerState, c: AdjustBalanceCommand): void {
  const wallet = p.activeWallet(c.payload.walletId);
  const delta = checkedSubtract(c.payload.targetBalanceMinor, balanceBefore(state, wallet.id));
  if (delta === 0) return;
  p.post(wallet, {
    deltaMinor: delta,
    entryType: 'ADJUSTMENT',
    sourceType: 'wallet',
    sourceId: wallet.id,
    affectsBalance: true,
    inReports: false,
    adjustmentKind: 'reconcile',
    occurredAt: c.payload.occurredAt,
    occurredTz: c.payload.occurredTz,
    occurredLocalDate: c.payload.occurredLocalDate,
  });
}

/**
 * Changes the opening balance without touching the OPENING entry (ADR-002): posts the
 * difference as an `openingCorrection` ADJUSTMENT dated like the OPENING entry, so the
 * wallet's history reads as if it had opened with the new amount.
 */
function correctOpening(p: Posting, state: LedgerState, c: CorrectOpeningCommand): void {
  const wallet = p.activeWallet(c.payload.walletId);
  const opening = state.entries.find((e) => e.walletId === wallet.id && e.entryType === 'OPENING');
  if (!opening) {
    throw new DomainError('VALIDATION_ERROR', `wallet ${wallet.id} has no opening entry`);
  }
  const delta = checkedSubtract(c.payload.openingMinor, openingBalance(state.entries, wallet.id));
  if (delta === 0) return;
  p.post(wallet, {
    deltaMinor: delta,
    entryType: 'ADJUSTMENT',
    sourceType: 'wallet',
    sourceId: wallet.id,
    affectsBalance: true,
    inReports: false,
    adjustmentKind: 'openingCorrection',
    occurredAt: opening.occurredAt,
    occurredTz: opening.occurredTz,
    occurredLocalDate: opening.occurredLocalDate,
  });
}

function recordTransaction(p: Posting, state: LedgerState, c: RecordTransactionCommand): void {
  if (state.transactions.has(c.payload.transactionId)) {
    throw new DomainError('VALIDATION_ERROR', `transaction ${c.payload.transactionId} exists`);
  }
  const wallet = p.activeWallet(c.payload.walletId);
  p.postTransaction(p.transactionRecord(c.payload, wallet, undefined, null), wallet);
}

function existingTransaction(state: LedgerState, id: Uuid): Transaction {
  const transaction = state.transactions.get(id);
  if (!transaction) throw new DomainError('NOT_FOUND', `transaction ${id} not found`);
  if (transaction.status === 'void') {
    throw new DomainError('VALIDATION_ERROR', `transaction ${id} is void`);
  }
  if (transaction.transferId !== null) {
    throw new DomainError('VALIDATION_ERROR', 'a transfer fee changes through its transfer');
  }
  return transaction;
}

function reviseTransaction(p: Posting, state: LedgerState, c: ReviseTransactionCommand): void {
  const existing = existingTransaction(state, c.payload.transactionId);
  p.checkVersion(existing.version);
  if (existing.settlementId !== undefined) throw debtError('interestProtected');
  const wallet = p.activeWallet(c.payload.walletId);
  // EP-078: the same digits in another currency would be a different amount.
  if (wallet.currency !== existing.currency) {
    throw new DomainError('VALIDATION_ERROR', 'a transaction cannot change currency');
  }
  checkOriginalChange(activeRefundsOf(state, existing.id), existing, c.payload);
  p.reverse(existing.id);
  const replacement = p.transactionRecord(c.payload, wallet, existing, null);
  p.postTransaction(replacement, wallet);
  p.revision('transaction', replacement, earlierTransactionValues(existing, c.payload));
}

/** ADR-020: updates the record and its version, and posts nothing. No change does nothing. */
function annotateTransaction(p: Posting, state: LedgerState, c: AnnotateTransactionCommand): void {
  const existing = existingTransaction(state, c.payload.transactionId);
  p.checkVersion(existing.version);
  if (c.payload.priority !== null && existing.kind !== 'expense') {
    throw new DomainError('VALIDATION_ERROR', 'only expenses have a priority (FR-003)');
  }
  if (c.payload.allocations !== undefined && existing.settlementId !== undefined) {
    throw debtError('interestProtected');
  }
  checkAllocations({ ...c.payload, amountMinor: existing.amountMinor });
  const earlier = earlierTransactionValues(existing, c.payload);
  const sameLines = sameAllocations(existing.allocations, c.payload.allocations);
  if (Object.keys(earlier).length === 0 && sameLines) return;
  const updated: Transaction = {
    ...existing,
    categoryId: c.payload.categoryId,
    note: c.payload.note,
    priority: c.payload.priority,
    ...(c.payload.allocations === undefined ? {} : { allocations: c.payload.allocations }),
    schemaVersion: transactionSchemaVersion(c.payload),
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  };
  if (c.payload.allocations === undefined) delete updated.allocations;
  p.draft.transactions.push(updated);
  p.revision('transaction', updated, earlier);
}

function voidTransaction(p: Posting, state: LedgerState, c: VoidTransactionCommand): void {
  const existing = existingTransaction(state, c.payload.transactionId);
  p.checkVersion(existing.version);
  if (existing.settlementId !== undefined) throw debtError('interestProtected');
  if (activeRefundsOf(state, existing.id).length > 0) throw refundError('originalProtected');
  p.reverse(existing.id);
  p.draft.transactions.push(p.voided(existing));
}

function existingTransfer(state: LedgerState, id: Uuid): Transfer {
  const transfer = state.transfers.get(id);
  if (!transfer) throw new DomainError('NOT_FOUND', `transfer ${id} not found`);
  if (transfer.status === 'void') {
    throw new DomainError('VALIDATION_ERROR', `transfer ${id} is void`);
  }
  return transfer;
}

function recordTransfer(p: Posting, state: LedgerState, c: RecordTransferCommand): void {
  if (state.transfers.has(c.payload.transferId)) {
    throw new DomainError('VALIDATION_ERROR', `transfer ${c.payload.transferId} exists`);
  }
  p.settleFee(p.postTransfer(c.payload, undefined), c.payload);
}

function reviseTransfer(p: Posting, state: LedgerState, c: ReviseTransferCommand): void {
  const existing = existingTransfer(state, c.payload.transferId);
  p.checkVersion(existing.version);
  // EP-078: neither side may change currency.
  if (
    p.wallet(c.payload.sourceWalletId).currency !== existing.sourceCurrency ||
    p.wallet(c.payload.destinationWalletId).currency !== existing.destinationCurrency
  ) {
    throw new DomainError('VALIDATION_ERROR', 'a transfer cannot change currency');
  }
  const fee = feeOf(state, existing.id);
  const feeRefunds = fee ? activeRefundsOf(state, fee.id) : [];
  if (fee && feeRefunds.length > 0) {
    // A changed fee keeps its record, so its refunds stay linked to it.
    if (c.payload.fee?.transactionId !== fee.id) throw refundError('originalProtected');
    checkOriginalChange(feeRefunds, fee, {
      kind: 'expense',
      amountMinor: c.payload.fee.amountMinor,
      affectsBalance: fee.affectsBalance,
      inReports: fee.inReports,
      occurredLocalDate: c.payload.occurredLocalDate,
    });
  }
  p.reverse(existing.id);
  const replacement = p.postTransfer(c.payload, existing);
  p.settleFee(replacement, c.payload);
  p.revision('transfer', replacement, earlierTransferValues(existing, c.payload));
}

/** ADR-020: updates the note and the version, and posts nothing. No change does nothing. */
function annotateTransfer(p: Posting, state: LedgerState, c: AnnotateTransferCommand): void {
  const existing = existingTransfer(state, c.payload.transferId);
  p.checkVersion(existing.version);
  const earlier = earlierTransferValues(existing, c.payload);
  if (Object.keys(earlier).length === 0) return;
  const updated: Transfer = {
    ...existing,
    note: c.payload.note,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  };
  p.draft.transfers.push(updated);
  p.revision('transfer', updated, earlier);
}

function voidTransfer(p: Posting, state: LedgerState, c: VoidTransferCommand): void {
  const existing = existingTransfer(state, c.payload.transferId);
  p.checkVersion(existing.version);
  const fee = feeOf(state, existing.id);
  if (fee && activeRefundsOf(state, fee.id).length > 0) throw refundError('hasFeeRefunds');
  p.reverse(existing.id);
  p.settleFee(existing, null);
  p.draft.transfers.push(p.voided(existing));
}

/** ADR-025: voids a transfer and its fee's refunds in one command; every earlier record stays. */
function voidTransferWithFeeRefunds(
  p: Posting,
  state: LedgerState,
  c: VoidTransferWithFeeRefundsCommand,
): void {
  const existing = existingTransfer(state, c.payload.transferId);
  p.checkVersion(existing.version);
  const fee = feeOf(state, existing.id);
  for (const refund of fee ? activeRefundsOf(state, fee.id) : []) {
    p.reverse(refund.id);
    p.draft.refunds.push(p.voided(refund));
  }
  p.reverse(existing.id);
  p.settleFee(existing, null);
  p.draft.transfers.push(p.voided(existing));
}

function existingMovement(state: LedgerState, id: Uuid): Movement {
  const movement = state.movements.get(id);
  if (!movement) throw new DomainError('NOT_FOUND', `movement ${id} not found`);
  if (movement.status === 'void') {
    throw new DomainError('VALIDATION_ERROR', `movement ${id} is void`);
  }
  return movement;
}

function recordMovement(p: Posting, state: LedgerState, c: RecordMovementCommand): void {
  if (state.movements.has(c.payload.movementId)) {
    throw new DomainError('VALIDATION_ERROR', `movement ${c.payload.movementId} exists`);
  }
  // A debt's movements are posted only by its own commands, which keep the debt in step.
  if (c.payload.subject?.type === 'debt') throw debtError('movementProtected');
  p.postMovement(c.payload, undefined);
}

function reviseMovement(p: Posting, state: LedgerState, c: ReviseMovementCommand): void {
  const existing = existingMovement(state, c.payload.movementId);
  p.checkVersion(existing.version);
  if (existing.subject?.type === 'debt') throw debtError('movementProtected');
  // EP-078: the same digits in another currency would be a different amount.
  if (p.wallet(c.payload.walletId).currency !== existing.currency) {
    throw new DomainError('VALIDATION_ERROR', 'a movement cannot change currency');
  }
  p.reverse(existing.id);
  p.postMovement(c.payload, existing);
}

function voidMovement(p: Posting, state: LedgerState, c: VoidMovementCommand): void {
  const existing = existingMovement(state, c.payload.movementId);
  p.checkVersion(existing.version);
  if (existing.subject?.type === 'debt') throw debtError('movementProtected');
  p.reverse(existing.id);
  p.draft.movements.push(p.voided(existing));
}

function existingRefund(state: LedgerState, id: Uuid): Refund {
  const refund = state.refunds.get(id);
  if (!refund) throw new DomainError('NOT_FOUND', `refund ${id} not found`);
  if (refund.status === 'void') {
    throw new DomainError('VALIDATION_ERROR', `refund ${id} is void`);
  }
  return refund;
}

function recordRefund(p: Posting, state: LedgerState, c: RecordRefundCommand): void {
  if (state.refunds.has(c.payload.refundId)) {
    throw new DomainError('VALIDATION_ERROR', `refund ${c.payload.refundId} exists`);
  }
  const originalId = c.payload.originalTransactionId;
  if (originalId !== null && c.payload.categoryId !== null) throw refundError('categoryRules');
  p.postRefund(
    c.payload,
    undefined,
    originalId === null ? null : refundableOriginal(state, originalId),
  );
}

function reviseRefund(p: Posting, state: LedgerState, c: ReviseRefundCommand): void {
  const existing = existingRefund(state, c.payload.refundId);
  p.checkVersion(existing.version);
  // EP-078: the same digits in another currency would be a different amount.
  if (p.wallet(c.payload.walletId).currency !== existing.currency) {
    throw new DomainError('VALIDATION_ERROR', 'a refund cannot change currency');
  }
  // refund.link alone changes the link, and it posts nothing.
  if (c.payload.originalTransactionId !== existing.originalTransactionId) {
    throw refundError('linkChanged');
  }
  const originalId = existing.originalTransactionId;
  if (originalId !== null && c.payload.categoryId !== null) throw refundError('categoryRules');
  const original = originalId === null ? null : refundableOriginal(state, originalId);
  p.reverse(existing.id);
  p.postRefund(c.payload, existing, original);
}

function voidRefund(p: Posting, state: LedgerState, c: VoidRefundCommand): void {
  const existing = existingRefund(state, c.payload.refundId);
  p.checkVersion(existing.version);
  p.reverse(existing.id);
  p.draft.refunds.push(p.voided(existing));
}

/**
 * ADR-039: updates a refund's note, or an unlinked refund's category, and its version; posts
 * nothing. No change does nothing. Adds no `record_revisions` row, as `refund.link` adds none:
 * that table covers transactions and transfers (OD-40).
 */
function annotateRefund(p: Posting, state: LedgerState, c: AnnotateRefundCommand): void {
  const existing = existingRefund(state, c.payload.refundId);
  p.checkVersion(existing.version);
  if (existing.originalTransactionId !== null && c.payload.categoryId !== null) {
    throw refundError('categoryRules');
  }
  if (existing.originalTransactionId === null && c.payload.categoryId === null) {
    throw refundError('categoryRules');
  }
  if (existing.categoryId === c.payload.categoryId && existing.note === c.payload.note) return;
  p.draft.refunds.push({
    ...existing,
    categoryId: c.payload.categoryId,
    note: c.payload.note,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

/** ADR-025: attaches an unlinked refund to its expense. Posts nothing; the refund keeps its month. */
function linkRefund(p: Posting, state: LedgerState, c: LinkRefundCommand): void {
  const existing = existingRefund(state, c.payload.refundId);
  p.checkVersion(existing.version);
  if (existing.originalTransactionId !== null) throw refundError('alreadyLinked');
  const original = refundableOriginal(state, c.payload.originalTransactionId);
  if (
    original.affectsBalance !== existing.affectsBalance ||
    original.inReports !== existing.inReports
  ) {
    throw refundError('flagsDiffer');
  }
  if (c.payload.rate !== null && existing.currency === original.currency) {
    throw refundError('appliedMismatch');
  }
  const applied = appliedOf(
    { amountMinor: existing.amountMinor, appliedAmountMinor: c.payload.appliedAmountMinor },
    existing.currency,
    original.currency,
  );
  checkAgainstOriginal(
    state,
    { refundId: existing.id, occurredLocalDate: existing.occurredLocalDate },
    applied,
    original,
  );
  p.draft.refunds.push({
    ...existing,
    originalTransactionId: original.id,
    categoryId: null,
    appliedAmountMinor: applied,
    appliedCurrency: original.currency,
    rate: c.payload.rate,
    rateDate: c.payload.rateDate,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

// ---------------------------------------------------------------------------------------------
// Debts (ADR-004, ADR-019, ADR-021; EP-016). A debt posts nothing itself; its movements do.
// ---------------------------------------------------------------------------------------------

/** Every rejection names its problem, so the application can show the right message. */
function debtError(problem: string): DomainError {
  return new DomainError('VALIDATION_ERROR', `debt:${problem}`);
}

/** Cash leaves the wallet when lending, arrives when borrowing. */
const OPENING_PURPOSE = { receivable: 'DEBT_LEND', payable: 'DEBT_BORROW' } as const;
/** Money comes back for a receivable, goes out for a payable. */
const REPAYMENT_PURPOSE = {
  receivable: 'DEBT_REPAYMENT_IN',
  payable: 'DEBT_REPAYMENT_OUT',
} as const;

function existingDebt(state: LedgerState, id: Uuid): Debt {
  const debt = state.debts.get(id);
  if (!debt || debt.deletedAt !== null) throw new DomainError('NOT_FOUND', `debt ${id} not found`);
  if (debt.status === 'void') throw new DomainError('VALIDATION_ERROR', `debt ${id} is void`);
  return debt;
}

function activeSettlementsOf(state: LedgerState, debtId: Uuid): DebtSettlement[] {
  return [...state.debtSettlements.values()].filter(
    (s) => s.debtId === debtId && s.status === 'posted',
  );
}

function checkCounterparty(c: { personId: Uuid | null; counterpartyName: string | null }): void {
  if ((c.personId === null) === (c.counterpartyName === null)) throw debtError('counterparty');
}

function checkNewMovement(state: LedgerState, id: Uuid): void {
  if (state.movements.has(id)) {
    throw new DomainError('VALIDATION_ERROR', `movement ${id} exists`);
  }
}

/** Posts a debt's movement, in the debt's currency, with the debt as its subject. */
function postDebtMovement(
  p: Posting,
  debt: Pick<Debt, 'id' | 'currency'>,
  fields: Pick<MovementInput, 'movementId' | 'walletId' | 'purpose' | 'amountMinor' | 'note'> &
    Pick<Debt, 'occurredAt' | 'occurredTz' | 'occurredLocalDate'>,
  previous: Movement | undefined,
): void {
  // EP-078 and Batch 6 D7: a debt is paid in its own currency, never converted.
  if (p.activeWallet(fields.walletId).currency !== debt.currency) throw debtError('currency');
  p.postMovement({ ...fields, subject: { type: 'debt', id: debt.id } }, previous);
}

function openDebt(p: Posting, state: LedgerState, c: OpenDebtCommand): void {
  const input = c.payload;
  if (state.debts.has(input.debtId)) {
    throw new DomainError('VALIDATION_ERROR', `debt ${input.debtId} exists`);
  }
  checkCounterparty(input);
  const debt: Debt = {
    id: input.debtId,
    ownerId: c.actorId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    occurredAt: input.occurredAt,
    occurredTz: input.occurredTz,
    occurredLocalDate: input.occurredLocalDate,
    direction: input.direction,
    personId: input.personId,
    counterpartyName: input.counterpartyName,
    principalMinor: input.principalMinor,
    currency: input.currency,
    walletId: input.cash?.walletId ?? null,
    movementId: input.cash?.movementId ?? null,
    dueDate: input.dueDate,
    // EP-033: left out when not set, so a debt without a reminder is stored as before.
    ...(input.reminderDaysBefore == null ? {} : { reminderDaysBefore: input.reminderDaysBefore }),
    note: input.note,
    writeOff: null,
    status: 'posted',
  };
  if (input.cash) {
    if (p.activeWallet(input.cash.walletId).ownerId !== debt.ownerId) {
      throw new DomainError('FORBIDDEN', 'the wallet belongs to another owner');
    }
    checkNewMovement(state, input.cash.movementId);
    postDebtMovement(
      p,
      debt,
      {
        movementId: input.cash.movementId,
        walletId: input.cash.walletId,
        purpose: OPENING_PURPOSE[debt.direction],
        amountMinor: debt.principalMinor,
        note: null,
        occurredAt: input.occurredAt,
        occurredTz: input.occurredTz,
        occurredLocalDate: input.occurredLocalDate,
      },
      undefined,
    );
  }
  p.draft.debts.push(debt);
}

function reviseDebt(p: Posting, state: LedgerState, c: ReviseDebtCommand): void {
  const existing = existingDebt(state, c.payload.debtId);
  p.checkVersion(existing.version);
  if (existing.writeOff !== null) throw debtError('writtenOff');
  const input = c.payload;
  const repaid = activeSettlementsOf(state, existing.id).reduce(
    (sum, s) => checkedAdd(sum, s.principalMinor),
    0,
  );
  // ADR-021: principal never falls below what was already paid.
  if (input.principalMinor < repaid) throw debtError('belowSettled');
  if (input.cash && existing.movementId !== null && input.cash.movementId !== existing.movementId) {
    throw debtError('cashChanged');
  }
  const previous =
    existing.movementId === null ? undefined : existingMovement(state, existing.movementId);
  if (previous) p.reverse(previous.id);
  if (input.cash) {
    if (!previous) checkNewMovement(state, input.cash.movementId);
    postDebtMovement(
      p,
      existing,
      {
        movementId: input.cash.movementId,
        walletId: input.cash.walletId,
        purpose: OPENING_PURPOSE[existing.direction],
        amountMinor: input.principalMinor,
        note: null,
        occurredAt: input.occurredAt,
        occurredTz: input.occurredTz,
        occurredLocalDate: input.occurredLocalDate,
      },
      previous,
    );
  } else if (previous) {
    p.draft.movements.push(p.voided(previous));
  }
  p.draft.debts.push({
    ...existing,
    principalMinor: input.principalMinor,
    walletId: input.cash?.walletId ?? null,
    movementId: input.cash?.movementId ?? null,
    occurredAt: input.occurredAt,
    occurredTz: input.occurredTz,
    occurredLocalDate: input.occurredLocalDate,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

/** ADR-020: who, the due date and the note. Posts nothing; no change does nothing. */
function annotateDebt(p: Posting, state: LedgerState, c: AnnotateDebtCommand): void {
  const existing = existingDebt(state, c.payload.debtId);
  p.checkVersion(existing.version);
  checkCounterparty(c.payload);
  const { personId, counterpartyName, dueDate, note } = c.payload;
  const reminder =
    c.payload.reminderDaysBefore === undefined ||
    (c.payload.reminderDaysBefore ?? null) === (existing.reminderDaysBefore ?? null)
      ? {}
      : { reminderDaysBefore: c.payload.reminderDaysBefore };
  if (
    existing.personId === personId &&
    existing.counterpartyName === counterpartyName &&
    existing.dueDate === dueDate &&
    existing.note === note &&
    !('reminderDaysBefore' in reminder)
  ) {
    return;
  }
  p.draft.debts.push({
    ...existing,
    personId,
    counterpartyName,
    dueDate,
    ...reminder,
    note,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

function voidDebt(p: Posting, state: LedgerState, c: VoidDebtCommand): void {
  const existing = existingDebt(state, c.payload.debtId);
  p.checkVersion(existing.version);
  if (activeSettlementsOf(state, existing.id).length > 0) throw debtError('hasSettlements');
  if (existing.movementId !== null) {
    const movement = existingMovement(state, existing.movementId);
    p.reverse(movement.id);
    p.draft.movements.push(p.voided(movement));
  }
  p.draft.debts.push(p.voided(existing));
}

/**
 * ADR-021: one payment, as one command: the repayment movement, the optional interest, and the
 * optional excess as a new opposite debt (ADR-004). Overpayment without an excess is rejected.
 */
function settleDebt(p: Posting, state: LedgerState, c: SettleDebtCommand): void {
  const input = c.payload;
  if (state.debtSettlements.has(input.settlementId)) {
    throw new DomainError('VALIDATION_ERROR', `settlement ${input.settlementId} exists`);
  }
  const debt = existingDebt(state, input.debtId);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  checkNewMovement(state, input.movementId);
  const outstanding = outstandingOf(debt, activeSettlementsOf(state, debt.id));
  if (
    input.excess === null
      ? input.principalMinor > outstanding
      : input.principalMinor !== outstanding
  ) {
    throw debtError('overpayment');
  }
  const when = {
    occurredAt: input.occurredAt,
    occurredTz: input.occurredTz,
    occurredLocalDate: input.occurredLocalDate,
  };
  postDebtMovement(
    p,
    debt,
    {
      movementId: input.movementId,
      walletId: input.walletId,
      purpose: REPAYMENT_PURPOSE[debt.direction],
      amountMinor: input.principalMinor,
      note: null,
      ...when,
    },
    undefined,
  );
  const wallet = p.activeWallet(input.walletId);
  if (input.interest) {
    if (state.transactions.has(input.interest.transactionId)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `transaction ${input.interest.transactionId} exists`,
      );
    }
    // ADR-021: interest paid is an expense; interest received is income (Batch 6, D6).
    const interest = p.transactionRecord(
      {
        transactionId: input.interest.transactionId,
        kind: debt.direction === 'payable' ? 'expense' : 'income',
        walletId: wallet.id,
        categoryId: input.interest.categoryId,
        amountMinor: input.interest.amountMinor,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...when,
      },
      wallet,
      undefined,
      null,
    );
    p.postTransaction({ ...interest, settlementId: input.settlementId }, wallet);
  }
  p.draft.debtSettlements.push({
    id: input.settlementId,
    ownerId: debt.ownerId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    ...when,
    debtId: debt.id,
    walletId: wallet.id,
    currency: debt.currency,
    principalMinor: input.principalMinor,
    movementId: input.movementId,
    interestMinor: input.interest?.amountMinor ?? null,
    interestTransactionId: input.interest?.transactionId ?? null,
    note: input.note,
    status: 'posted',
  });
  if (input.excess) {
    const excess = input.excess;
    if (state.debts.has(excess.debtId)) {
      throw new DomainError('VALIDATION_ERROR', `debt ${excess.debtId} exists`);
    }
    checkNewMovement(state, excess.movementId);
    const direction = debt.direction === 'receivable' ? 'payable' : 'receivable';
    const opposite: Debt = {
      id: excess.debtId,
      ownerId: debt.ownerId,
      createdAt: c.issuedAt,
      updatedAt: c.issuedAt,
      schemaVersion: SCHEMA_VERSION,
      version: 0,
      deletedAt: null,
      deviceId: c.deviceId,
      ...when,
      direction,
      personId: debt.personId,
      counterpartyName: debt.counterpartyName,
      principalMinor: excess.amountMinor,
      currency: debt.currency,
      walletId: wallet.id,
      movementId: excess.movementId,
      dueDate: null,
      note: null,
      writeOff: null,
      status: 'posted',
    };
    postDebtMovement(
      p,
      opposite,
      {
        movementId: excess.movementId,
        walletId: wallet.id,
        purpose: OPENING_PURPOSE[direction],
        amountMinor: excess.amountMinor,
        note: null,
        ...when,
      },
      undefined,
    );
    p.draft.debts.push(opposite);
  }
}

/** ADR-021: reverses the payment's movement and interest together; the debt is owed again. */
function voidSettlement(p: Posting, state: LedgerState, c: VoidSettlementCommand): void {
  const existing = state.debtSettlements.get(c.payload.settlementId);
  if (!existing) {
    throw new DomainError('NOT_FOUND', `settlement ${c.payload.settlementId} not found`);
  }
  if (existing.status === 'void') {
    throw new DomainError('VALIDATION_ERROR', `settlement ${existing.id} is void`);
  }
  p.checkVersion(existing.version);
  const debt = existingDebt(state, existing.debtId);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  const movement = existingMovement(state, existing.movementId);
  p.reverse(movement.id);
  p.draft.movements.push(p.voided(movement));
  if (existing.interestTransactionId !== null) {
    const interest = state.transactions.get(existing.interestTransactionId);
    if (!interest) {
      throw new DomainError('NOT_FOUND', `transaction ${existing.interestTransactionId} not found`);
    }
    if (interest.status === 'posted') {
      p.reverse(interest.id);
      p.draft.transactions.push(p.voided(interest));
    }
  }
  p.draft.debtSettlements.push(p.voided(existing));
}

/** ADR-004, Batch 6 D8: closes what is still owed with no wallet effect. */
function writeOffDebt(p: Posting, state: LedgerState, c: WriteOffDebtCommand): void {
  const existing = existingDebt(state, c.payload.debtId);
  p.checkVersion(existing.version);
  if (existing.writeOff !== null) throw debtError('writtenOff');
  const outstanding = outstandingOf(existing, activeSettlementsOf(state, existing.id));
  if (outstanding === 0) throw debtError('nothingOwed');
  p.draft.debts.push({
    ...existing,
    writeOff: {
      amountMinor: outstanding,
      occurredAt: c.payload.occurredAt,
      occurredTz: c.payload.occurredTz,
      occurredLocalDate: c.payload.occurredLocalDate,
      recordedAt: c.issuedAt,
    },
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

function reopenDebt(p: Posting, state: LedgerState, c: ReopenDebtCommand): void {
  const existing = existingDebt(state, c.payload.debtId);
  p.checkVersion(existing.version);
  if (existing.writeOff === null) throw debtError('notWrittenOff');
  p.draft.debts.push({
    ...existing,
    writeOff: null,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

function run(p: Posting, state: LedgerState, command: LedgerCommand): void {
  switch (command.type) {
    case 'wallet.postOpening':
      return postOpening(p, state, command);
    case 'wallet.adjustBalance':
      return adjustBalance(p, state, command);
    case 'wallet.correctOpening':
      return correctOpening(p, state, command);
    case 'transaction.record':
      return recordTransaction(p, state, command);
    case 'transaction.revise':
      return reviseTransaction(p, state, command);
    case 'transaction.annotate':
      return annotateTransaction(p, state, command);
    case 'transaction.void':
      return voidTransaction(p, state, command);
    case 'transfer.record':
      return recordTransfer(p, state, command);
    case 'transfer.revise':
      return reviseTransfer(p, state, command);
    case 'transfer.annotate':
      return annotateTransfer(p, state, command);
    case 'transfer.void':
      return voidTransfer(p, state, command);
    case 'movement.record':
      return recordMovement(p, state, command);
    case 'movement.revise':
      return reviseMovement(p, state, command);
    case 'movement.void':
      return voidMovement(p, state, command);
    case 'refund.record':
      return recordRefund(p, state, command);
    case 'refund.revise':
      return reviseRefund(p, state, command);
    case 'refund.void':
      return voidRefund(p, state, command);
    case 'refund.annotate':
      return annotateRefund(p, state, command);
    case 'refund.link':
      return linkRefund(p, state, command);
    case 'transfer.voidWithFeeRefunds':
      return voidTransferWithFeeRefunds(p, state, command);
    case 'debt.open':
      return openDebt(p, state, command);
    case 'debt.revise':
      return reviseDebt(p, state, command);
    case 'debt.annotate':
      return annotateDebt(p, state, command);
    case 'debt.void':
      return voidDebt(p, state, command);
    case 'debt.settle':
      return settleDebt(p, state, command);
    case 'debt.voidSettlement':
      return voidSettlement(p, state, command);
    case 'debt.writeOff':
      return writeOffDebt(p, state, command);
    case 'debt.reopen':
      return reopenDebt(p, state, command);
  }
}

/**
 * Applies a ledger command. A repeated idempotency key with the same content returns
 * the original outcome and leaves the state unchanged; the same key with different
 * content is rejected. Failures leave the state unchanged and are not recorded.
 */
export function applyLedgerCommand(
  state: LedgerState,
  command: LedgerCommand,
  ids: IdGenerator,
): ApplyResult {
  const print = fingerprint(command);
  const prior = state.processed.get(command.idempotencyKey);
  if (prior) {
    if (prior.fingerprint === print) return { state, outcome: prior.outcome, replayed: true };
    return {
      state,
      outcome: {
        ok: false,
        code: 'IDEMPOTENCY_REPLAY',
        message: 'idempotency key reused with a different command',
      },
      replayed: false,
    };
  }

  const posting = new Posting(state, command, ids);
  const { draft } = posting;
  let entries: LedgerEntry[];
  const warnings: NegativeBalanceWarning[] = [];
  try {
    run(posting, state, command);
    entries = [...state.entries, ...draft.entries];
    // Inside the try: a balance that leaves the safe-integer range rejects the command.
    for (const walletId of draft.wallets) {
      const balanceMinor = checkedAdd(
        balanceBefore(state, walletId),
        walletBalance(draft.entries, walletId),
      );
      if (balanceMinor < 0) warnings.push({ code: 'NEGATIVE_BALANCE', walletId, balanceMinor });
    }
  } catch (error) {
    if (error instanceof DomainError) {
      return {
        state,
        outcome: { ok: false, code: error.code, message: error.message },
        replayed: false,
      };
    }
    throw error;
  }

  const outcome: LedgerSuccess = {
    ok: true,
    entries: draft.entries,
    transactions: draft.transactions,
    transfers: draft.transfers,
    movements: draft.movements,
    refunds: draft.refunds,
    ...(draft.debts.length > 0 ? { debts: draft.debts } : {}),
    ...(draft.debtSettlements.length > 0 ? { debtSettlements: draft.debtSettlements } : {}),
    revisions: draft.revisions,
    warnings,
  };
  const transactions = new Map(state.transactions);
  for (const t of draft.transactions) transactions.set(t.id, t);
  const transfers = new Map(state.transfers);
  for (const t of draft.transfers) transfers.set(t.id, t);
  const movements = new Map(state.movements);
  for (const m of draft.movements) movements.set(m.id, m);
  const refunds = new Map(state.refunds);
  for (const r of draft.refunds) refunds.set(r.id, r);
  const debts = new Map(state.debts);
  for (const d of draft.debts) debts.set(d.id, d);
  const debtSettlements = new Map(state.debtSettlements);
  for (const s of draft.debtSettlements) debtSettlements.set(s.id, s);
  const processed = new Map(state.processed);
  processed.set(command.idempotencyKey, { fingerprint: print, outcome });
  return {
    state: {
      ...state,
      transactions,
      transfers,
      movements,
      refunds,
      debts,
      debtSettlements,
      entries,
      processed,
    },
    outcome,
    replayed: false,
  };
}
