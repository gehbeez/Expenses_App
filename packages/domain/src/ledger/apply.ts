// Ledger posting engine (EP-006): applies one ledger command to a LedgerState and
// returns the new state. Pure and deterministic given the injected IdGenerator: all
// timestamps come from the command. Rules: ADR-001 (money), ADR-002 (opening, flags,
// reversals), ADR-003 (transfers and fees), ADR-007 (idempotency, versions), ADR-019 (movements),
// ADR-020 (category and metadata changes post nothing), ADR-025 (refunds).
import type {
  AcquireAssetCommand,
  AcquireFinancedAssetCommand,
  CorrectFinancedAssetCommand,
  AnnotateHoldingCommand,
  BuyHoldingCommand,
  Holding,
  HoldingCashInput,
  HoldingTrade,
  SellHoldingCommand,
  VoidHoldingCommand,
  VoidHoldingTradeCommand,
  AnnotateAssetCommand,
  Asset,
  AssetCashInput,
  DisposeAssetCommand,
  ReopenAssetCommand,
  ReviseAssetCommand,
  SellAllAssetCommand,
  SellAssetPartCommand,
  SetAssetDetailsCommand,
  UndoAssetPartSaleCommand,
  VoidAssetCommand,
  AddDebtChargeCommand,
  AdjustBalanceCommand,
  AnnotateDebtCommand,
  CorrectFinancedPurchaseCommand,
  CreateFinancedPurchaseCommand,
  Debt,
  DebtCharge,
  DebtChargeInput,
  DebtSettlement,
  RebateDebtChargeCommand,
  SettleDebtEarlyCommand,
  VoidDebtChargeCommand,
  OpenDebtCommand,
  ReopenDebtCommand,
  ReviseDebtCommand,
  SettleDebtCommand,
  VoidDebtCommand,
  VoidSettlementCommand,
  WriteOffDebtCommand,
  AddLentChargeCommand,
  CancelForgivenessCommand,
  CorrectLentChargeCommand,
  ForgiveDebtCommand,
  LentCharge,
  ReturnFinancedPurchaseCommand,
  ReturnLentChargeCommand,
  ReturnIncomeCommand,
  VoidLentChargeCommand,
  WaiveLentChargeCommand,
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
  AnnotateGroupCommand,
  RecordGroupCommand,
  TransactionGroup,
  VoidGroupCommand,
  Wallet,
} from '@expense-planner/contracts';
import { ASSET_FINANCED_SCHEMA_VERSION, ASSET_PART_SALE_SCHEMA_VERSION } from '../assets.ts';
import { holdingPosition, isOversold, liveTrades, samePurity } from '../holdings.ts';
import { checkAllocations, sameAllocations, transactionSchemaVersion } from '../allocations.ts';
import { categoryFields, spreadOverPayments, type PurchaseLine } from '../receipts.ts';
import {
  ADR048_REFUND_SCHEMA_VERSION,
  ADR048_SETTLEMENT_SCHEMA_VERSION,
  chargeRemainingOf,
  debtBasisOf,
  debtSchemaVersion,
  FINANCED_SCHEMA_VERSION,
  hasAdr048Fields,
  lentChargeStates,
  lentChargesUnpaidOf,
  lowestOwedFrom,
  outstandingOf,
  principalOwedOf,
  settledOf,
} from '../debts.ts';
import { DomainError } from '../errors.ts';
import {
  INCOME_RETURN_SCHEMA_VERSION,
  INCOME_TRANSACTION_RETURN_SCHEMA_VERSION,
  activeIncomeReturns,
  checkIncomeReturnLines,
  returnablePayments,
  strandedReturns,
} from '../incomeReturns.ts';
import { localDateOf } from '../time.ts';
import { checkedAdd, checkedSubtract } from '../money.ts';
import type { IdGenerator } from '../ports.ts';
import { activeEntries, openingBalance, walletBalance } from './balance.ts';
import { earlierTransactionValues, earlierTransferValues } from './fieldClass.ts';
import { fingerprint, isRetryOf } from './fingerprint.ts';
import type { ApplyResult, LedgerState, LedgerSuccess, NegativeBalanceWarning } from './state.ts';

const SCHEMA_VERSION = 1;
// Transaction records are version 2 from EP-010 (priority), 3 when split (EP-048): see
// `transactionSchemaVersion`.
/** Ledger entries with a movement type are version 2 (ADR-018); older entries stay version 1. */
const MOVEMENT_ENTRY_SCHEMA_VERSION = 2;

/** Ledger entries with the refund type are version 3 (ADR-018); older entries keep theirs. */
const REFUND_ENTRY_SCHEMA_VERSION = 3;

/** ADR-049: an `INCOME_RETURN` entry is version 4, a type older apps do not know (ADR-018). */
const INCOME_RETURN_ENTRY_SCHEMA_VERSION = 4;
/** EP-017: schema version of new purchase groups (contracts, TRANSACTION_GROUP_SCHEMA_VERSION). */
const TRANSACTION_GROUP_SCHEMA_VERSION = 1;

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
  transactionGroups: TransactionGroup[];
  assets: Asset[];
  holdings: Holding[];
  holdingTrades: HoldingTrade[];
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
    transactionGroups: [],
    assets: [],
    holdings: [],
    holdingTrades: [],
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

  voided<
    T extends
      | Transaction
      | Transfer
      | Movement
      | Refund
      | Debt
      | DebtSettlement
      | Asset
      | Holding
      | HoldingTrade,
  >(record: T): T {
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
  // ADR-048: a financed purchase is refunded only through its Return, and a charge added to the
  // debt only by its rebate (EP-038, Q1). A charge paid now is refunded like any expense.
  if (original.financedByDebtId !== undefined) throw refundError('financed');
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
  if (existing.debtCharge !== undefined) throw debtError('chargeProtected');
  const purchaseDebt =
    existing.financedByDebtId === undefined
      ? null
      : checkPurchaseRevise(state, existing, c.payload);
  const wallet = p.activeWallet(c.payload.walletId);
  // EP-078: the same digits in another currency would be a different amount.
  if (wallet.currency !== existing.currency) {
    throw new DomainError('VALIDATION_ERROR', 'a transaction cannot change currency');
  }
  // EP-017 (D9): a payment of a purchase stays an expense of that purchase.
  if (existing.groupId !== undefined && c.payload.kind !== 'expense')
    throw groupError('expenseOnly');
  checkOriginalChange(activeRefundsOf(state, existing.id), existing, c.payload);
  p.reverse(existing.id);
  const record = p.transactionRecord(c.payload, wallet, existing, null);
  // EP-038: a financed purchase stays tied to its debt; EP-017: a payment to its purchase.
  const replacement = {
    ...record,
    ...(existing.financedByDebtId === undefined
      ? {}
      : { financedByDebtId: existing.financedByDebtId }),
    ...(existing.groupId === undefined ? {} : { groupId: existing.groupId }),
  };
  p.postTransaction(replacement, wallet);
  // EP-038: the debt keeps the purchase's date, which payments may not precede.
  if (purchaseDebt && purchaseDebt.occurredAt !== c.payload.occurredAt) {
    p.draft.debts.push({
      ...purchaseDebt,
      ...whenOf(c.payload),
      version: purchaseDebt.version + 1,
      updatedAt: c.issuedAt,
      deviceId: c.deviceId,
    });
  }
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
  // EP-038 (D9): a financed purchase or a charge keeps one category.
  if (
    c.payload.allocations !== undefined &&
    (existing.financedByDebtId !== undefined || existing.debtCharge !== undefined)
  ) {
    throw debtError('purchaseSplit');
  }
  writeAnnotation(p, existing, c.payload, c);
}

/** Writes a category or metadata change: the record and its version, never an entry (ADR-020). */
function writeAnnotation(
  p: Posting,
  existing: Transaction,
  payload: Omit<AnnotateTransactionCommand['payload'], 'transactionId'>,
  c: LedgerCommand,
): void {
  checkAllocations({ ...payload, amountMinor: existing.amountMinor });
  const earlier = earlierTransactionValues(existing, payload);
  const sameLines = sameAllocations(existing.allocations, payload.allocations);
  if (Object.keys(earlier).length === 0 && sameLines) return;
  const updated: Transaction = {
    ...existing,
    categoryId: payload.categoryId,
    note: payload.note,
    priority: payload.priority,
    ...(payload.allocations === undefined ? {} : { allocations: payload.allocations }),
    schemaVersion: transactionSchemaVersion(payload),
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  };
  if (payload.allocations === undefined) delete updated.allocations;
  p.draft.transactions.push(updated);
  p.revision('transaction', updated, earlier);
}

function voidTransaction(p: Posting, state: LedgerState, c: VoidTransactionCommand): void {
  const existing = existingTransaction(state, c.payload.transactionId);
  p.checkVersion(existing.version);
  if (existing.settlementId !== undefined) throw debtError('interestProtected');
  if (existing.debtCharge !== undefined) throw debtError('chargeProtected');
  if (existing.financedByDebtId !== undefined) return voidPurchase(p, state, existing);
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
  // EP-042: likewise an asset's, through the asset commands.
  if (c.payload.subject?.type === 'asset') throw assetError('movementProtected');
  // EP-043: a holding's, through the holding commands (ADR-031).
  if (c.payload.subject?.type === 'holding') throw holdingError('movementProtected');
  p.postMovement(c.payload, undefined);
}

function reviseMovement(p: Posting, state: LedgerState, c: ReviseMovementCommand): void {
  const existing = existingMovement(state, c.payload.movementId);
  p.checkVersion(existing.version);
  if (existing.subject?.type === 'debt') throw debtError('movementProtected');
  if (existing.subject?.type === 'asset') throw assetError('movementProtected');
  if (existing.subject?.type === 'holding') throw holdingError('movementProtected');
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
  if (existing.subject?.type === 'asset') throw assetError('movementProtected');
  if (existing.subject?.type === 'holding') throw holdingError('movementProtected');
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

/** ADR-049 (R9): an income return changes only by being voided and entered again. */
function notIncomeReturn(refund: Refund): void {
  if (refund.returnsIncome === true) throw refundError('incomeReturn');
}

function reviseRefund(p: Posting, state: LedgerState, c: ReviseRefundCommand): void {
  const existing = existingRefund(state, c.payload.refundId);
  notIncomeReturn(existing);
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
  // ADR-048: a refund off what is owed is owed again from its date. An income return (ADR-049)
  // never changed what is owed, so voiding it changes no debt.
  if (existing.againstDebtId !== undefined && existing.returnsIncome !== true) {
    const debt = existingDebt(state, existing.againstDebtId);
    if (debt.writeOff !== null) throw debtError('writtenOff');
    p.draft.debts.push({
      ...debt,
      refunds: (debt.refunds ?? []).map((r) =>
        r.refundId === existing.id ? { ...r, status: 'void' as const } : r,
      ),
      version: debt.version + 1,
      updatedAt: c.issuedAt,
      deviceId: c.deviceId,
    });
  }
}

/**
 * ADR-039: updates a refund's note, or an unlinked refund's category, and its version; posts
 * nothing. No change does nothing. Adds no `record_revisions` row, as `refund.link` adds none:
 * that table covers transactions and transfers (OD-40).
 */
function annotateRefund(p: Posting, state: LedgerState, c: AnnotateRefundCommand): void {
  const existing = existingRefund(state, c.payload.refundId);
  notIncomeReturn(existing);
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
  notIncomeReturn(existing);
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
  // EP-038: a financed purchase's debt changes through the purchase's correction (ADR-021), and
  // a financed asset's through the asset's (EP-117, ADR-054).
  if (isFinancingDebt(existing)) throw debtError('purchaseLinked');
  const input = c.payload;
  // ADR-021: what is owed never falls below what was already paid (charges count, EP-038; and
  // forgiveness and charges on money lent, ADR-048: the principal part never goes below zero).
  const settlements = activeSettlementsOf(state, existing.id);
  const revised = { ...existing, principalMinor: input.principalMinor };
  if (principalOwedOf(revised, settlements) < 0) throw debtError('belowSettled');
  checkTimeline(revised, settlements, revised.occurredAt);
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
  // EP-038 (Q3): absent leaves it; false is stored only to turn an earlier true off.
  const overdue =
    c.payload.overdueReminder === undefined ||
    c.payload.overdueReminder === (existing.overdueReminder ?? false)
      ? {}
      : { overdueReminder: c.payload.overdueReminder };
  if (
    existing.personId === personId &&
    existing.counterpartyName === counterpartyName &&
    existing.dueDate === dueDate &&
    existing.note === note &&
    !('reminderDaysBefore' in reminder) &&
    !('overdueReminder' in overdue)
  ) {
    return;
  }
  p.draft.debts.push({
    ...existing,
    personId,
    counterpartyName,
    dueDate,
    ...reminder,
    ...overdue,
    note,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

function voidDebt(p: Posting, state: LedgerState, c: VoidDebtCommand): void {
  const existing = existingDebt(state, c.payload.debtId);
  p.checkVersion(existing.version);
  if (isFinancingDebt(existing)) throw debtError('purchaseLinked');
  if (activeSettlementsOf(state, existing.id).length > 0) throw debtError('hasSettlements');
  if (existing.movementId !== null) {
    const movement = existingMovement(state, existing.movementId);
    p.reverse(movement.id);
    p.draft.movements.push(p.voided(movement));
  }
  p.draft.debts.push(p.voided({ ...existing, ...voidedCharges(p, state, existing) }));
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
  // EP-038 (ADR-021): a correction, charge or rebate from another device goes to review first.
  if (input.expectedBasisMinor !== undefined && input.expectedBasisMinor !== debtBasisOf(debt)) {
    throw new DomainError('VERSION_CONFLICT', `debt ${debt.id} changed since it was read`);
  }
  checkPaymentDate(debt, input.occurredAt);
  const settlements = activeSettlementsOf(state, debt.id);
  // ADR-048 (A1): the principal takes what is owed apart from charges on money lent; the charge
  // part takes only unpaid charges. With an excess, both must be paid in full.
  const principalOwed = principalOwedOf(debt, settlements);
  const chargesUnpaid = lentChargesUnpaidOf(debt, settlements);
  const chargePart = input.charge?.amountMinor ?? 0;
  if (input.charge && debt.direction !== 'receivable') throw debtError('lentChargePayable');
  if (chargePart > chargesUnpaid) throw debtError('chargeOverpayment');
  if (
    input.excess === null
      ? input.principalMinor > principalOwed
      : input.principalMinor !== principalOwed || chargePart !== chargesUnpaid
  ) {
    throw debtError('overpayment');
  }
  const when = {
    occurredAt: input.occurredAt,
    occurredTz: input.occurredTz,
    occurredLocalDate: input.occurredLocalDate,
  };
  const wallet = writeSettlement(p, state, debt, input, c);
  const paid = p.draft.debtSettlements.at(-1);
  if (paid) checkTimeline(debt, [...settlements, paid], paid.occurredAt);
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
  // ADR-048 (D4): interest given back stays tied to the payment; void its refunds first. This
  // also closes a gap on main, where the refund outlived its voided interest.
  if (
    existing.interestTransactionId !== null &&
    activeRefundsOf(state, existing.interestTransactionId).length > 0
  ) {
    throw refundError('originalProtected');
  }
  // A payment of charges alone has no movement (ADR-048, A1).
  if (existing.movementId !== null) {
    const movement = existingMovement(state, existing.movementId);
    p.reverse(movement.id);
    p.draft.movements.push(p.voided(movement));
  }
  // The interest and, on money lent, the charge part's income are voided with the payment.
  for (const id of [existing.interestTransactionId, existing.chargeTransactionId ?? null]) {
    if (id === null) continue;
    const part = state.transactions.get(id);
    if (!part) throw new DomainError('NOT_FOUND', `transaction ${id} not found`);
    if (part.status === 'posted') {
      p.reverse(part.id);
      p.draft.transactions.push(p.voided(part));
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
      // EP-038 (Q4): kind and reason, so the debt is kept at schema version 2 and an older app
      // cannot reopen it and lose this write-off from the history.
      kind: 'writeOff',
      reason: c.payload.reason ?? null,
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
    // EP-038 (Q4): the write-off stays in the history, with when it was reopened.
    pastWriteOffs: [
      ...(existing.pastWriteOffs ?? []),
      { ...existing.writeOff, reopenedAt: c.issuedAt },
    ],
    writeOff: null,
    version: existing.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

/** Debt settlement fields every payment command shares; ADR-048 adds the charge part (A1). */
type SettlementFields = Pick<SettleDebtCommand['payload'], 'charge'> &
  Pick<
    SettleDebtCommand['payload'],
    | 'settlementId'
    | 'walletId'
    | 'movementId'
    | 'principalMinor'
    | 'interest'
    | 'note'
    | 'occurredAt'
    | 'occurredTz'
    | 'occurredLocalDate'
  >;

/**
 * ADR-021: one payment: the repayment movement, the optional interest (an expense when paid,
 * income when received, Batch 6 D6) and the settlement record. Limits are the caller's.
 */
function writeSettlement(
  p: Posting,
  state: LedgerState,
  debt: Debt,
  input: SettlementFields,
  c: LedgerCommand,
): Wallet {
  if (state.debtSettlements.has(input.settlementId)) {
    throw new DomainError('VALIDATION_ERROR', `settlement ${input.settlementId} exists`);
  }
  const when = {
    occurredAt: input.occurredAt,
    occurredTz: input.occurredTz,
    occurredLocalDate: input.occurredLocalDate,
  };
  if (input.movementId !== null && input.principalMinor > 0) {
    checkNewMovement(state, input.movementId);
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
  } else if (input.movementId !== null || input.principalMinor > 0 || !input.charge) {
    // ADR-048 (A1): only a payment of charges alone has no principal and no movement.
    throw debtError('principalOrCharges');
  } else if (p.activeWallet(input.walletId).currency !== debt.currency) {
    throw debtError('currency');
  }
  const wallet = p.activeWallet(input.walletId);
  if (input.interest) {
    checkNewTransaction(state, input.interest.transactionId);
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
  // ADR-048 (A1): the part paying charges on money lent is income when received.
  const charge = input.charge ?? null;
  if (charge) {
    checkNewTransaction(state, charge.transactionId);
    if (charge.transactionId === input.interest?.transactionId) {
      throw new DomainError('VALIDATION_ERROR', `transaction ${charge.transactionId} exists`);
    }
    const income = p.transactionRecord(
      {
        transactionId: charge.transactionId,
        kind: 'income',
        walletId: wallet.id,
        categoryId: charge.categoryId,
        amountMinor: charge.amountMinor,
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
    p.postTransaction({ ...income, settlementId: input.settlementId }, wallet);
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
    movementId: input.principalMinor > 0 ? input.movementId : null,
    interestMinor: input.interest?.amountMinor ?? null,
    interestTransactionId: input.interest?.transactionId ?? null,
    ...(charge
      ? { chargeMinor: charge.amountMinor, chargeTransactionId: charge.transactionId }
      : {}),
    note: input.note,
    status: 'posted',
  });
  return wallet;
}

function checkNewTransaction(state: LedgerState, id: Uuid): void {
  if (state.transactions.has(id)) {
    throw new DomainError('VALIDATION_ERROR', `transaction ${id} exists`);
  }
}

// ---------------------------------------------------------------------------------------------
// Financed purchases and debt charges (EP-038; ADR-021, ADR-030). Every record a command touches
// is written in that one command (D24). The ADR-021 invariant holds after each: price + charges
// (after rebates) + interest paid = cash paid + amount owed + amount written off.
// ---------------------------------------------------------------------------------------------

type When = Pick<Debt, 'occurredAt' | 'occurredTz' | 'occurredLocalDate'>;

function whenOf(input: When): When {
  return {
    occurredAt: input.occurredAt,
    occurredTz: input.occurredTz,
    occurredLocalDate: input.occurredLocalDate,
  };
}

/**
 * An expense with no wallet effect that always counts in reports (ADR-021): the purchase, or a
 * charge added to the debt. It sits in a wallet of the debt's currency.
 */
function postFinancedExpense(
  p: Posting,
  debt: Pick<Debt, 'id' | 'currency' | 'ownerId'>,
  fields: Pick<
    TransactionInput,
    'transactionId' | 'walletId' | 'categoryId' | 'amountMinor' | 'note' | 'priority'
  > &
    When,
  previous: Transaction | undefined,
  chargeId: Uuid | null,
): void {
  const wallet = p.activeWallet(fields.walletId);
  if (wallet.currency !== debt.currency) throw debtError('currency');
  if (wallet.ownerId !== debt.ownerId) {
    throw new DomainError('FORBIDDEN', 'the wallet belongs to another owner');
  }
  const record = p.transactionRecord(
    { ...fields, kind: 'expense', affectsBalance: false, inReports: true },
    wallet,
    previous,
    null,
  );
  p.postTransaction(
    {
      ...record,
      financedByDebtId: debt.id,
      ...(chargeId === null ? {} : { debtCharge: { debtId: debt.id, chargeId } }),
    },
    wallet,
  );
}

/** A charge's expense: added to the debt (no wallet effect) or paid now from its wallet. */
function postChargeExpense(
  p: Posting,
  state: LedgerState,
  debt: Pick<Debt, 'id' | 'currency' | 'ownerId' | 'direction'>,
  charge: DebtChargeInput,
  when: When,
): void {
  // EP-038 (Q6): charges only on debts the user owes; charges on money lent are EP-105.
  if (debt.direction !== 'payable') throw debtError('chargeReceivable');
  checkNewTransaction(state, charge.transactionId);
  const fields = {
    transactionId: charge.transactionId,
    walletId: charge.walletId,
    categoryId: charge.categoryId,
    amountMinor: charge.amountMinor,
    note: charge.note,
    priority: null,
    ...when,
  };
  if (charge.addedToDebt) {
    postFinancedExpense(p, debt, fields, undefined, charge.chargeId);
    return;
  }
  const wallet = p.activeWallet(charge.walletId);
  if (wallet.currency !== debt.currency) throw debtError('currency');
  const record = p.transactionRecord(
    { ...fields, kind: 'expense', affectsBalance: true, inReports: true },
    wallet,
    undefined,
    null,
  );
  p.postTransaction(
    { ...record, debtCharge: { debtId: debt.id, chargeId: charge.chargeId } },
    wallet,
  );
}

function chargeRecord(charge: DebtChargeInput, when: When, recordedAt: string): DebtCharge {
  return {
    id: charge.chargeId,
    kind: charge.kind,
    addedToDebt: charge.addedToDebt,
    amountMinor: charge.amountMinor,
    transactionId: charge.transactionId,
    ...when,
    recordedAt,
    status: 'posted',
    rebates: [],
  };
}

function checkNewCharges(debt: Pick<Debt, 'charges'>, charges: readonly DebtChargeInput[]): void {
  const ids = new Set((debt.charges ?? []).map((c) => c.id));
  const transactions = new Set<Uuid>();
  for (const charge of charges) {
    if (ids.has(charge.chargeId) || transactions.has(charge.transactionId)) {
      throw new DomainError('VALIDATION_ERROR', `charge ${charge.chargeId} exists`);
    }
    ids.add(charge.chargeId);
    transactions.add(charge.transactionId);
  }
}

/** ADR-021: an everyday purchase paid in installments, with its debt, down payment and charges. */
function createFinancedPurchase(
  p: Posting,
  state: LedgerState,
  c: CreateFinancedPurchaseCommand,
): void {
  const input = c.payload;
  checkNewTransaction(state, input.transactionId);
  if (state.debts.has(input.debtId)) {
    throw new DomainError('VALIDATION_ERROR', `debt ${input.debtId} exists`);
  }
  checkCounterparty(input);
  const wallet = p.activeWallet(input.walletId);
  if (wallet.ownerId !== c.actorId) {
    throw new DomainError('FORBIDDEN', 'the wallet belongs to another owner');
  }
  // Something must be left to pay over time.
  if (input.downPayment && input.downPayment.amountMinor >= input.amountMinor) {
    throw debtError('downPaymentTooLarge');
  }
  checkNewCharges({}, input.charges);
  const when = whenOf(input);
  const debt: Debt = {
    id: input.debtId,
    ownerId: c.actorId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    ...when,
    direction: 'payable',
    personId: input.personId,
    counterpartyName: input.counterpartyName,
    principalMinor: input.amountMinor,
    currency: wallet.currency,
    walletId: null,
    movementId: null,
    dueDate: input.dueDate,
    ...(input.reminderDaysBefore == null ? {} : { reminderDaysBefore: input.reminderDaysBefore }),
    note: input.debtNote,
    writeOff: null,
    status: 'posted',
    sourceTransactionId: input.transactionId,
    ...(input.downPayment ? { downPaymentSettlementId: input.downPayment.settlementId } : {}),
    charges: input.charges.map((charge) => chargeRecord(charge, when, c.issuedAt)),
    principalCorrections: [],
  };
  postFinancedExpense(
    p,
    debt,
    {
      transactionId: input.transactionId,
      walletId: wallet.id,
      categoryId: input.categoryId,
      amountMinor: input.amountMinor,
      note: input.note,
      priority: input.priority,
      ...when,
    },
    undefined,
    null,
  );
  for (const charge of input.charges) postChargeExpense(p, state, debt, charge, when);
  if (input.downPayment) {
    writeSettlement(
      p,
      state,
      debt,
      {
        settlementId: input.downPayment.settlementId,
        walletId: input.downPayment.walletId,
        movementId: input.downPayment.movementId,
        principalMinor: input.downPayment.amountMinor,
        interest: null,
        note: null,
        ...when,
      },
      c,
    );
  }
  p.draft.debts.push(debt);
}

/** A debt made by a financed purchase (EP-038) or a financed asset (EP-117): changed only through them. */
function isFinancingDebt(debt: Pick<Debt, 'sourceTransactionId' | 'sourceAssetId'>): boolean {
  return debt.sourceTransactionId !== undefined || debt.sourceAssetId !== undefined;
}

/** The purchase's debt, which a financed purchase always has. */
function debtOfPurchase(state: LedgerState, purchase: Transaction): Debt {
  const debt = existingDebt(state, purchase.financedByDebtId ?? '');
  if (debt.sourceTransactionId !== purchase.id) throw debtError('chargeProtected');
  return debt;
}

/**
 * ADR-021 on `transaction.revise` of a financed purchase: the amount changes only through the
 * correction, the flags stay, and it is not dated after its first active payment.
 */
function checkPurchaseRevise(
  state: LedgerState,
  existing: Transaction,
  next: ReviseTransactionCommand['payload'],
): Debt {
  const debt = debtOfPurchase(state, existing);
  if (next.amountMinor !== existing.amountMinor) throw debtError('purchaseAmount');
  if (next.kind !== 'expense' || next.affectsBalance || !next.inReports) {
    throw debtError('purchaseFlags');
  }
  if (next.allocations !== undefined) throw debtError('purchaseSplit');
  const first = activeSettlementsOf(state, debt.id)
    .map((s) => s.occurredAt)
    .sort()[0];
  if (first !== undefined && next.occurredAt > first) throw debtError('purchaseDateAfterPayment');
  return debt;
}

/** EP-038: nothing is paid toward a financed purchase before it was bought. */
function checkPaymentDate(debt: Debt, occurredAt: string): void {
  if (isFinancingDebt(debt) && occurredAt < debt.occurredAt) {
    throw debtError('paymentBeforePurchase');
  }
}

/** Voids the posted charges of a debt with their expenses; returns the debt's new charge list. */
function voidedCharges(p: Posting, state: LedgerState, debt: Debt): Pick<Debt, 'charges'> {
  if (debt.charges === undefined) return {};
  return {
    charges: debt.charges.map((charge) => {
      if (charge.status !== 'posted') return charge;
      // ADR-048: a charge paid now that was refunded keeps its expense until the refund is voided.
      if (activeRefundsOf(state, charge.transactionId).length > 0) {
        throw refundError('originalProtected');
      }
      const expense = state.transactions.get(charge.transactionId);
      if (expense && expense.status === 'posted') {
        p.reverse(expense.id);
        p.draft.transactions.push(p.voided(expense));
      }
      return { ...charge, status: 'void' as const };
    }),
  };
}

/**
 * ADR-021: a financed purchase is voided only while no payment is active; it takes its debt and
 * charges with it, as they were recorded together.
 */
function voidPurchase(p: Posting, state: LedgerState, purchase: Transaction): void {
  const debt = debtOfPurchase(state, purchase);
  if (activeSettlementsOf(state, debt.id).length > 0) throw debtError('purchaseHasPayments');
  // ADR-048: never while the purchase has active refunds (ADR-025).
  if (activeRefundsOf(state, purchase.id).length > 0) throw refundError('originalProtected');
  p.reverse(purchase.id);
  p.draft.transactions.push(p.voided(purchase));
  p.draft.debts.push(p.voided({ ...debt, ...voidedCharges(p, state, debt) }));
}

/** The principal repaid now must equal what the command's device saw (ADR-021: review). */
function checkRepaid(state: LedgerState, debt: Debt, expected: MinorAmount): MinorAmount {
  const repaid = settledOf(debt, activeSettlementsOf(state, debt.id));
  if (repaid !== expected) {
    throw new DomainError('VERSION_CONFLICT', `debt ${debt.id}: payments changed since read`);
  }
  return repaid;
}

/** ADR-021: corrects the price, reversing and replacing the purchase; no cash moves. */
function correctFinancedPurchase(
  p: Posting,
  state: LedgerState,
  c: CorrectFinancedPurchaseCommand,
): void {
  const input = c.payload;
  const purchase = existingTransaction(state, input.transactionId);
  if (purchase.financedByDebtId === undefined || purchase.debtCharge !== undefined) {
    throw debtError('notFinanced');
  }
  p.checkVersion(purchase.version);
  const debt = debtOfPurchase(state, purchase);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  checkRepaid(state, debt, input.expectedRepaidMinor);
  if (input.amountMinor === purchase.amountMinor) throw debtError('nothingToCorrect');
  // ADR-048: never below what was refunded (ADR-025's protection of the original).
  if (input.amountMinor < refundedOf(state, purchase.id)) throw refundError('originalProtected');
  // What is owed never goes below zero (ADR-021 "Limits"), on any date (ADR-048).
  const settlements = activeSettlementsOf(state, debt.id);
  const corrected = { ...debt, principalMinor: input.amountMinor };
  if (outstandingOf(corrected, settlements) < 0) throw debtError('belowSettled');
  checkTimeline(corrected, settlements, corrected.occurredAt);
  if ((debt.principalCorrections ?? []).some((k) => k.id === input.correctionId)) {
    throw new DomainError('VALIDATION_ERROR', `correction ${input.correctionId} exists`);
  }
  p.reverse(purchase.id);
  postFinancedExpense(
    p,
    debt,
    {
      transactionId: purchase.id,
      walletId: purchase.walletId,
      categoryId: purchase.categoryId,
      amountMinor: input.amountMinor,
      note: purchase.note,
      priority: purchase.priority,
      ...whenOf(purchase),
    },
    purchase,
    null,
  );
  p.draft.debts.push({
    ...debt,
    principalMinor: input.amountMinor,
    principalCorrections: [
      ...(debt.principalCorrections ?? []),
      {
        id: input.correctionId,
        fromMinor: purchase.amountMinor,
        toMinor: input.amountMinor,
        ...whenOf(input),
        recordedAt: c.issuedAt,
      },
    ],
    version: debt.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

function addDebtCharge(p: Posting, state: LedgerState, c: AddDebtChargeCommand): void {
  const debt = existingDebt(state, c.payload.debtId);
  p.checkVersion(debt.version);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  checkNewCharges(debt, [c.payload.charge]);
  const when = whenOf(c.payload);
  postChargeExpense(p, state, debt, c.payload.charge, when);
  p.draft.debts.push({
    ...debt,
    charges: [...(debt.charges ?? []), chargeRecord(c.payload.charge, when, c.issuedAt)],
    version: debt.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

function postedCharge(debt: Debt, chargeId: Uuid): DebtCharge {
  const charge = debt.charges?.find((k) => k.id === chargeId);
  if (!charge) throw new DomainError('NOT_FOUND', `charge ${chargeId} not found`);
  if (charge.status !== 'posted') {
    throw new DomainError('VALIDATION_ERROR', `charge ${chargeId} is void`);
  }
  return charge;
}

function replaceCharge(debt: Debt, charge: DebtCharge): DebtCharge[] {
  return (debt.charges ?? []).map((k) => (k.id === charge.id ? charge : k));
}

/** Cancels a charge entered by mistake: its expense is reversed and what is owed falls. */
function voidDebtCharge(p: Posting, state: LedgerState, c: VoidDebtChargeCommand): void {
  const debt = existingDebt(state, c.payload.debtId);
  p.checkVersion(debt.version);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  const charge = postedCharge(debt, c.payload.chargeId);
  if (charge.addedToDebt) {
    const settlements = activeSettlementsOf(state, debt.id);
    const owed = outstandingOf(debt, settlements);
    if (chargeRemainingOf(charge) > owed) throw debtError('belowSettled');
    checkTimeline(
      { ...debt, charges: replaceCharge(debt, { ...charge, status: 'void' }) },
      settlements,
      charge.occurredAt,
    );
  } else if (activeRefundsOf(state, charge.transactionId).length > 0) {
    // ADR-048: a charge paid now that was refunded is cancelled only after its refunds.
    throw refundError('originalProtected');
  }
  const expense = state.transactions.get(charge.transactionId);
  if (expense && expense.status === 'posted') {
    p.reverse(expense.id);
    p.draft.transactions.push(p.voided(expense));
  }
  p.draft.debts.push({
    ...debt,
    charges: replaceCharge(debt, { ...charge, status: 'void' }),
    version: debt.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

/**
 * EP-038 (Q1): part of a charge added to the debt given back, with no cash. The expense is
 * reversed and replaced at what is left, keeping the charge's date (or voided when nothing is
 * left); the charge keeps its first amount and lists the rebate. Returns the updated charge.
 */
function applyRebate(
  p: Posting,
  state: LedgerState,
  debt: Debt,
  charge: DebtCharge,
  rebate: { rebateId: Uuid; amountMinor: MinorAmount } & When,
  owed: MinorAmount,
  recordedAt: string,
): DebtCharge {
  if (!charge.addedToDebt) throw debtError('rebateNotAllowed');
  const left = chargeRemainingOf(charge);
  if (rebate.amountMinor > left || rebate.amountMinor > owed) throw debtError('rebateTooLarge');
  if ((debt.charges ?? []).some((k) => k.rebates.some((r) => r.id === rebate.rebateId))) {
    throw new DomainError('VALIDATION_ERROR', `rebate ${rebate.rebateId} exists`);
  }
  const expense = state.transactions.get(charge.transactionId);
  if (!expense || expense.status !== 'posted') {
    throw new DomainError('NOT_FOUND', `transaction ${charge.transactionId} not found`);
  }
  p.reverse(expense.id);
  const remaining = checkedSubtract(left, rebate.amountMinor);
  if (remaining === 0) {
    p.draft.transactions.push(p.voided(expense));
  } else {
    postFinancedExpense(
      p,
      debt,
      {
        transactionId: expense.id,
        walletId: expense.walletId,
        categoryId: expense.categoryId,
        amountMinor: remaining,
        note: expense.note,
        priority: expense.priority,
        ...whenOf(expense),
      },
      expense,
      charge.id,
    );
  }
  return {
    ...charge,
    rebates: [
      ...charge.rebates,
      { id: rebate.rebateId, amountMinor: rebate.amountMinor, ...whenOf(rebate), recordedAt },
    ],
  };
}

function rebateDebtCharge(p: Posting, state: LedgerState, c: RebateDebtChargeCommand): void {
  const input = c.payload;
  const debt = existingDebt(state, input.debtId);
  p.checkVersion(debt.version);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  checkRepaid(state, debt, input.expectedRepaidMinor);
  const owed = outstandingOf(debt, activeSettlementsOf(state, debt.id));
  const charge = applyRebate(
    p,
    state,
    debt,
    postedCharge(debt, input.chargeId),
    { rebateId: input.rebateId, amountMinor: input.amountMinor, ...whenOf(input) },
    owed,
    c.issuedAt,
  );
  checkTimeline(
    { ...debt, charges: replaceCharge(debt, charge) },
    activeSettlementsOf(state, debt.id),
    input.occurredAt,
  );
  p.draft.debts.push({
    ...debt,
    charges: replaceCharge(debt, charge),
    version: debt.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

/**
 * EP-038 (D4, Q5): settles a debt in full: rebates of charges (Q1), the final payment with any
 * settlement fee as its interest, and any settlement discount as a write-off of that kind. They
 * add up exactly to what is owed, so no amount counts under two of them.
 */
function settleDebtEarly(p: Posting, state: LedgerState, c: SettleDebtEarlyCommand): void {
  const input = c.payload;
  let debt = existingDebt(state, input.debtId);
  p.checkVersion(debt.version);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  checkRepaid(state, debt, input.expectedRepaidMinor);
  checkPaymentDate(debt, input.occurredAt);
  // ADR-048 (A1): charges on money lent are paid as income through a payment, never here.
  if (lentChargesUnpaidOf(debt, activeSettlementsOf(state, debt.id)) > 0) {
    throw debtError('lentChargesUnpaid');
  }
  const owed = outstandingOf(debt, activeSettlementsOf(state, debt.id));
  let rebated = 0;
  for (const r of input.rebates) rebated = checkedAdd(rebated, r.amountMinor);
  const discount = input.discount?.amountMinor ?? 0;
  if (checkedAdd(checkedAdd(input.principalMinor, rebated), discount) !== owed) {
    throw debtError('settlementMismatch');
  }
  if (new Set(input.rebates.map((r) => r.chargeId)).size !== input.rebates.length) {
    throw debtError('settlementMismatch');
  }
  const when = whenOf(input);
  let left = owed;
  for (const r of input.rebates) {
    const charge = applyRebate(
      p,
      state,
      debt,
      postedCharge(debt, r.chargeId),
      { rebateId: r.rebateId, amountMinor: r.amountMinor, ...when },
      left,
      c.issuedAt,
    );
    left = checkedSubtract(left, r.amountMinor);
    debt = { ...debt, charges: replaceCharge(debt, charge) };
  }
  writeSettlement(p, state, debt, input, c);
  p.draft.debts.push({
    ...debt,
    writeOff:
      discount === 0
        ? null
        : {
            amountMinor: discount,
            ...when,
            recordedAt: c.issuedAt,
            kind: 'settlementDiscount',
            reason: input.discount?.reason ?? null,
          },
    version: debt.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

// ---------------------------------------------------------------------------------------------
// ADR-048 (EP-104, EP-105): refunds of a financed purchase, partial forgiveness and charges on
// money lent. None is income or expense except a refund (counted as one, ADR-025) and the charge
// part of a payment received (income, A1). What is owed never goes below zero on any date.
// ---------------------------------------------------------------------------------------------

/** ADR-048: refuses a change that takes what is owed below zero at `from` or any later date. */
function checkTimeline(debt: Debt, settlements: readonly DebtSettlement[], from: string): void {
  if (!hasAdr048Fields(debt)) return;
  if (lowestOwedFrom(debt, settlements, from) < 0) throw debtError('owedBelowZero');
}

/** The applied total of an expense's active refunds (ADR-025). */
function refundedOf(state: LedgerState, originalId: Uuid): MinorAmount {
  return activeRefundsOf(state, originalId).reduce(
    (sum, r) => checkedAdd(sum, r.appliedAmountMinor),
    0,
  );
}

/** What was owed, as the command's device saw it; another device's change goes to review. */
function checkOwed(debt: Debt, settlements: readonly DebtSettlement[], expected: number): void {
  if (outstandingOf(debt, settlements) !== expected) {
    throw new DomainError('VERSION_CONFLICT', `debt ${debt.id}: what is owed changed since read`);
  }
}

function checkNewRefund(state: LedgerState, id: Uuid): void {
  if (state.refunds.has(id)) throw new DomainError('VALIDATION_ERROR', `refund ${id} exists`);
}

function updatedDebt(debt: Debt, fields: Partial<Debt>, c: LedgerCommand): Debt {
  return {
    ...debt,
    ...fields,
    version: debt.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  };
}

/** A refund of a financed purchase, in its wallet part or its debt part (ADR-048). */
function financedRefund(
  p: Posting,
  c: ReturnFinancedPurchaseCommand,
  purchase: Transaction,
  wallet: Wallet,
  part: { refundId: Uuid; amountMinor: MinorAmount; appliedMinor: MinorAmount },
  extra: Pick<Refund, 'rate' | 'rateDate'> & { againstDebtId?: Uuid },
): void {
  const input = c.payload;
  const cash = extra.againstDebtId === undefined;
  const refund: Refund = {
    id: part.refundId,
    ownerId: wallet.ownerId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    ...whenOf(input),
    walletId: wallet.id,
    amountMinor: part.amountMinor,
    currency: wallet.currency,
    appliedAmountMinor: part.appliedMinor,
    appliedCurrency: purchase.currency,
    rate: extra.rate,
    rateDate: extra.rateDate,
    originalTransactionId: purchase.id,
    categoryId: null,
    note: input.note,
    // Cash returned counts in the wallet's balance; a refund off what is owed moves no cash, the
    // mirror of the purchase's own entry. Both always count in reports (ADR-021, ADR-048).
    affectsBalance: cash,
    inReports: true,
    status: 'posted',
    ...(cash ? {} : { againstDebtId: extra.againstDebtId }),
    returnGroupId: input.returnId,
  };
  p.post(wallet, {
    schemaVersion: REFUND_ENTRY_SCHEMA_VERSION,
    deltaMinor: part.amountMinor,
    entryType: 'REFUND',
    sourceType: 'refund',
    sourceId: refund.id,
    affectsBalance: cash,
    inReports: true,
    ...whenOf(input),
  });
  p.draft.refunds.push(refund);
}

/**
 * ADR-048 (D2, D3): one Return of a financed purchase: cash to a wallet, a reduction of what is
 * owed, or both, all or nothing. The purchase's expense falls once, by the total, in the refund's
 * month; the debt part never takes what is owed below zero on any date.
 */
function returnFinancedPurchase(
  p: Posting,
  state: LedgerState,
  c: ReturnFinancedPurchaseCommand,
): void {
  const input = c.payload;
  const purchase = existingTransaction(state, input.transactionId);
  if (purchase.financedByDebtId === undefined || purchase.debtCharge !== undefined) {
    throw debtError('notFinanced');
  }
  const debt = debtOfPurchase(state, purchase);
  if (input.debt) {
    p.checkVersion(debt.version);
    if (debt.writeOff !== null) throw debtError('writtenOff');
  }
  const settlements = activeSettlementsOf(state, debt.id);
  checkOwed(debt, settlements, input.expectedOwedMinor);
  const refunded = refundedOf(state, purchase.id);
  if (refunded !== input.expectedRefundedMinor) {
    throw new DomainError(
      'VERSION_CONFLICT',
      `purchase ${purchase.id}: refunds changed since read`,
    );
  }
  if (input.occurredLocalDate < purchase.occurredLocalDate) throw refundError('beforeOriginal');
  if (input.wallet && input.debt && input.wallet.refundId === input.debt.refundId) {
    throw new DomainError('VALIDATION_ERROR', `refund ${input.debt.refundId} exists`);
  }
  let total = 0;
  if (input.wallet) {
    const part = input.wallet;
    checkNewRefund(state, part.refundId);
    const wallet = p.activeWallet(part.walletId);
    if (wallet.ownerId !== purchase.ownerId) {
      throw new DomainError('FORBIDDEN', 'the refund and its original have different owners');
    }
    if (part.rate !== null && wallet.currency === purchase.currency) {
      throw refundError('appliedMismatch');
    }
    const applied = appliedOf(part, wallet.currency, purchase.currency);
    total = checkedAdd(total, applied);
    financedRefund(
      p,
      c,
      purchase,
      wallet,
      { refundId: part.refundId, amountMinor: part.amountMinor, appliedMinor: applied },
      { rate: part.rate, rateDate: part.rateDate },
    );
  }
  if (input.debt) {
    const part = input.debt;
    checkNewRefund(state, part.refundId);
    // The no-cash entry sits in the purchase's wallet, in the debt's currency (ADR-021).
    const wallet = p.activeWallet(purchase.walletId);
    total = checkedAdd(total, part.amountMinor);
    if (part.amountMinor > outstandingOf(debt, settlements)) throw debtError('refundOverOwed');
    const reduced = updatedDebt(
      debt,
      {
        refunds: [
          ...(debt.refunds ?? []),
          {
            refundId: part.refundId,
            amountMinor: part.amountMinor,
            ...whenOf(input),
            status: 'posted',
          },
        ],
      },
      c,
    );
    if (lowestOwedFrom(reduced, settlements, input.occurredAt) < 0) {
      throw debtError('refundOverOwed');
    }
    financedRefund(
      p,
      c,
      purchase,
      wallet,
      { refundId: part.refundId, amountMinor: part.amountMinor, appliedMinor: part.amountMinor },
      { rate: null, rateDate: null, againstDebtId: debt.id },
    );
    p.draft.debts.push(reduced);
  }
  // ADR-025: active refunds never exceed the purchase's current price.
  if (checkedAdd(refunded, total) > purchase.amountMinor) throw refundError('overCap');
}

function forgivenessOf(debt: Debt, id: Uuid) {
  const item = debt.forgiveness?.find((f) => f.id === id);
  if (!item) throw new DomainError('NOT_FOUND', `forgiveness ${id} not found`);
  return item;
}

/**
 * ADR-048 (D5, A2): lets part of a debt go, with no cash, income or expense. On money lent it
 * takes principal only; charges have their own waive. Never above what is owed on any date.
 */
function forgiveDebt(p: Posting, state: LedgerState, c: ForgiveDebtCommand): void {
  const input = c.payload;
  const debt = existingDebt(state, input.debtId);
  p.checkVersion(debt.version);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  const settlements = activeSettlementsOf(state, debt.id);
  checkOwed(debt, settlements, input.expectedOwedMinor);
  if ((debt.forgiveness ?? []).some((f) => f.id === input.forgivenessId)) {
    throw new DomainError('VALIDATION_ERROR', `forgiveness ${input.forgivenessId} exists`);
  }
  if (input.occurredLocalDate < debt.occurredLocalDate) throw debtError('beforeDebt');
  const principalOwed = principalOwedOf(debt, settlements);
  if (principalOwed === 0) throw debtError('nothingOwed');
  if (input.amountMinor > principalOwed) throw debtError('forgiveTooLarge');
  const forgiven = updatedDebt(
    debt,
    {
      forgiveness: [
        ...(debt.forgiveness ?? []),
        {
          id: input.forgivenessId,
          amountMinor: input.amountMinor,
          ...whenOf(input),
          reason: input.reason,
          recordedAt: c.issuedAt,
          cancelledAt: null,
        },
      ],
    },
    c,
  );
  if (lowestOwedFrom(forgiven, settlements, input.occurredAt) < 0) {
    throw debtError('forgiveTooLarge');
  }
  p.draft.debts.push(forgiven);
}

/** ADR-048 (D5): cancels a forgiveness; it stays in the history and is owed again. */
function cancelForgiveness(p: Posting, state: LedgerState, c: CancelForgivenessCommand): void {
  const debt = existingDebt(state, c.payload.debtId);
  p.checkVersion(debt.version);
  if (debt.writeOff !== null) throw debtError('writtenOff');
  const item = forgivenessOf(debt, c.payload.forgivenessId);
  if (item.cancelledAt !== null) throw debtError('forgivenessCancelled');
  p.draft.debts.push(
    updatedDebt(
      debt,
      {
        forgiveness: (debt.forgiveness ?? []).map((f) =>
          f.id === item.id ? { ...f, cancelledAt: c.issuedAt } : f,
        ),
      },
      c,
    ),
  );
}

/** A receivable debt open to charges on money lent (EP-105, ADR-048). */
function lentDebt(p: Posting, state: LedgerState, debtId: Uuid): Debt {
  const debt = existingDebt(state, debtId);
  p.checkVersion(debt.version);
  if (debt.direction !== 'receivable') throw debtError('lentChargePayable');
  if (debt.writeOff !== null) throw debtError('writtenOff');
  return debt;
}

function lentChargeOf(debt: Debt, chargeId: Uuid): LentCharge {
  const charge = debt.lentCharges?.find((k) => k.id === chargeId);
  if (!charge) throw new DomainError('NOT_FOUND', `charge ${chargeId} not found`);
  if (charge.status !== 'posted') {
    throw new DomainError('VALIDATION_ERROR', `charge ${chargeId} is void`);
  }
  return charge;
}

function withLentCharge(debt: Debt, charge: LentCharge): LentCharge[] {
  return (debt.lentCharges ?? []).map((k) => (k.id === charge.id ? charge : k));
}

/** What is already paid of a charge on money lent, oldest first (A1). */
function paidOfLentCharge(
  debt: Debt,
  settlements: readonly DebtSettlement[],
  chargeId: Uuid,
): { paidMinor: MinorAmount; unpaidMinor: MinorAmount } {
  const found = lentChargeStates(debt, settlements).find((k) => k.charge.id === chargeId);
  return { paidMinor: found?.paidMinor ?? 0, unpaidMinor: found?.unpaidMinor ?? 0 };
}

/** ADR-048 (D6): a charge on money lent raises what is owed; no wallet effect and no income. */
function addLentCharge(p: Posting, state: LedgerState, c: AddLentChargeCommand): void {
  const input = c.payload;
  const debt = lentDebt(p, state, input.debtId);
  if ((debt.lentCharges ?? []).some((k) => k.id === input.chargeId)) {
    throw new DomainError('VALIDATION_ERROR', `charge ${input.chargeId} exists`);
  }
  if (input.occurredLocalDate < debt.occurredLocalDate) throw debtError('beforeDebt');
  p.draft.debts.push(
    updatedDebt(
      debt,
      {
        lentCharges: [
          ...(debt.lentCharges ?? []),
          {
            id: input.chargeId,
            kind: input.kind,
            amountMinor: input.amountMinor,
            ...whenOf(input),
            note: input.note,
            recordedAt: c.issuedAt,
            status: 'posted',
            waives: [],
            corrections: [],
          },
        ],
      },
      c,
    ),
  );
}

/** ADR-048: a new amount or date for a charge on money lent; never below what is paid of it. */
function correctLentCharge(p: Posting, state: LedgerState, c: CorrectLentChargeCommand): void {
  const input = c.payload;
  const debt = lentDebt(p, state, input.debtId);
  const settlements = activeSettlementsOf(state, debt.id);
  checkOwed(debt, settlements, input.expectedOwedMinor);
  const charge = lentChargeOf(debt, input.chargeId);
  if (input.amountMinor === charge.amountMinor && input.occurredAt === charge.occurredAt) {
    throw debtError('nothingToCorrect');
  }
  if (input.occurredLocalDate < debt.occurredLocalDate) throw debtError('beforeDebt');
  const waived = charge.waives.reduce((sum, w) => checkedAdd(sum, w.amountMinor), 0);
  const { paidMinor } = paidOfLentCharge(debt, settlements, charge.id);
  if (input.amountMinor < checkedAdd(waived, paidMinor)) throw debtError('belowPaid');
  const corrected: LentCharge = {
    ...charge,
    amountMinor: input.amountMinor,
    ...whenOf(input),
    corrections: [
      ...charge.corrections,
      {
        fromMinor: charge.amountMinor,
        toMinor: input.amountMinor,
        from: whenOf(charge),
        recordedAt: c.issuedAt,
      },
    ],
  };
  const next = updatedDebt(debt, { lentCharges: withLentCharge(debt, corrected) }, c);
  const from = input.occurredAt < charge.occurredAt ? input.occurredAt : charge.occurredAt;
  if (lentChargesUnpaidOf(next, settlements) < 0) throw debtError('belowPaid');
  checkTimeline(next, settlements, from);
  p.draft.debts.push(next);
}

/** ADR-048 (A2): lets part of an unpaid charge on money lent go, with no income. */
function waiveLentCharge(p: Posting, state: LedgerState, c: WaiveLentChargeCommand): void {
  const input = c.payload;
  const debt = lentDebt(p, state, input.debtId);
  const settlements = activeSettlementsOf(state, debt.id);
  checkOwed(debt, settlements, input.expectedOwedMinor);
  const charge = lentChargeOf(debt, input.chargeId);
  if (debt.lentCharges?.some((k) => k.waives.some((w) => w.id === input.waiveId))) {
    throw new DomainError('VALIDATION_ERROR', `waive ${input.waiveId} exists`);
  }
  if (input.occurredLocalDate < charge.occurredLocalDate) throw debtError('beforeCharge');
  const { unpaidMinor } = paidOfLentCharge(debt, settlements, charge.id);
  if (input.amountMinor > unpaidMinor) throw debtError('waiveTooLarge');
  const waived: LentCharge = {
    ...charge,
    waives: [
      ...charge.waives,
      {
        id: input.waiveId,
        amountMinor: input.amountMinor,
        ...whenOf(input),
        recordedAt: c.issuedAt,
      },
    ],
  };
  const next = updatedDebt(debt, { lentCharges: withLentCharge(debt, waived) }, c);
  checkTimeline(next, settlements, input.occurredAt);
  p.draft.debts.push(next);
}

/** ADR-048: cancels a charge on money lent entered by mistake, while nothing of it is paid. */
function voidLentCharge(p: Posting, state: LedgerState, c: VoidLentChargeCommand): void {
  const debt = lentDebt(p, state, c.payload.debtId);
  const settlements = activeSettlementsOf(state, debt.id);
  checkOwed(debt, settlements, c.payload.expectedOwedMinor);
  const charge = lentChargeOf(debt, c.payload.chargeId);
  if (paidOfLentCharge(debt, settlements, charge.id).paidMinor > 0) {
    throw debtError('chargePaid');
  }
  const next = updatedDebt(
    debt,
    { lentCharges: withLentCharge(debt, { ...charge, status: 'void' }) },
    c,
  );
  if (lentChargesUnpaidOf(next, settlements) < 0) throw debtError('chargePaid');
  checkTimeline(next, settlements, charge.occurredAt);
  p.draft.debts.push(next);
}

/**
 * ADR-049 (EP-113): gives back a paid charge on money lent. One `INCOME_RETURN` entry takes the
 * cash out of a wallet in the debt's currency; what is owed, the charge, the payments and their
 * income stay as recorded. Each part returns one payment's share of the charge (P1, R5) and never
 * more than that share less its earlier returns (R12). Allowed after the debt is settled, written
 * off or forgiven (R11).
 */
function returnLentCharge(p: Posting, state: LedgerState, c: ReturnLentChargeCommand): void {
  const input = c.payload;
  checkNewRefund(state, input.refundId);
  const debt = existingDebt(state, input.debtId);
  if (debt.direction !== 'receivable') throw debtError('lentChargePayable');
  const charge = debt.lentCharges?.find((k) => k.id === input.chargeId);
  if (!charge) throw new DomainError('NOT_FOUND', `charge ${input.chargeId} not found`);
  const wallet = p.activeWallet(input.walletId);
  if (wallet.ownerId !== debt.ownerId) {
    throw new DomainError('FORBIDDEN', 'the wallet and the debt have different owners');
  }
  // R8: no conversion; the wallet is in the debt's currency.
  if (wallet.currency !== debt.currency) throw refundError('currency');
  // R13: not in the future, as the device saw its own date.
  if (input.occurredLocalDate > localDateOf(c.issuedAt, input.occurredTz)) {
    throw refundError('future');
  }
  const settlements = activeSettlementsOf(state, debt.id);
  const shares = returnablePayments(debt, settlements, state.refunds.values()).filter(
    (row) => row.chargeId === charge.id,
  );
  for (const part of input.parts) {
    const share = shares.find((row) => row.paymentId === part.paymentId);
    const paid = share?.paidMinor ?? 0;
    const returned = share?.returnedMinor ?? 0;
    // Another device changed the payments or returns: review, never a silent trim (ADR-007).
    if (paid !== part.expectedPaidMinor || returned !== part.expectedReturnedMinor) {
      throw new DomainError('VERSION_CONFLICT', `charge ${charge.id}: payments or returns changed`);
    }
    // R12: only what this payment paid of the charge, less its earlier returns.
    if (paid === 0 || part.amountMinor > checkedSubtract(paid, returned)) {
      throw refundError('overPaid');
    }
    // R13: never before the payment it returns.
    if (share && input.occurredLocalDate < share.paymentLocalDate) {
      throw refundError('beforeOriginal');
    }
  }
  const refund: Refund = {
    id: input.refundId,
    ownerId: debt.ownerId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: INCOME_RETURN_SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    ...whenOf(input),
    walletId: wallet.id,
    amountMinor: input.amountMinor,
    currency: wallet.currency,
    appliedAmountMinor: input.amountMinor,
    appliedCurrency: wallet.currency,
    rate: null,
    rateDate: null,
    originalTransactionId: null,
    categoryId: null,
    note: input.note,
    affectsBalance: true,
    inReports: true,
    status: 'posted',
    againstDebtId: debt.id,
    returnsIncome: true,
    chargeId: charge.id,
    parts: input.parts.map((part) => ({
      paymentId: part.paymentId,
      amountMinor: part.amountMinor,
    })),
  };
  p.post(wallet, {
    schemaVersion: INCOME_RETURN_ENTRY_SCHEMA_VERSION,
    deltaMinor: checkedSubtract(0, input.amountMinor),
    entryType: 'INCOME_RETURN',
    sourceType: 'refund',
    sourceId: refund.id,
    affectsBalance: true,
    inReports: true,
    ...whenOf(input),
  });
  p.draft.refunds.push(refund);
}

/**
 * ADR-050 (EP-116): gives back part or all of an income transaction. One `INCOME_RETURN` entry
 * takes the cash out of the wallet; the income never changes. The cap, the date and the amounts in
 * another currency follow an expense refund's rules (ADR-025): never above the income less its
 * active returns, in the income's currency; never before it; never in the future. A return copies
 * the income's flags (P8). The charge income of a payment on money lent is returned through
 * `debt.returnCharge` only (P2), so it can never be returned twice.
 */
function returnIncome(p: Posting, state: LedgerState, c: ReturnIncomeCommand): void {
  const input = c.payload;
  checkNewRefund(state, input.refundId);
  const income = state.transactions.get(input.transactionId);
  if (!income || income.kind !== 'income' || income.status !== 'posted') {
    throw refundError('originalNotIncome');
  }
  if (income.settlementId !== undefined) {
    const payment = state.debtSettlements.get(income.settlementId);
    if (!payment || payment.chargeTransactionId === income.id) throw refundError('chargeIncome');
  }
  const wallet = p.activeWallet(input.walletId);
  if (wallet.ownerId !== income.ownerId) {
    throw new DomainError('FORBIDDEN', 'the return and its income have different owners');
  }
  // A rate means nothing within one currency.
  if (input.rate !== null && wallet.currency === income.currency) {
    throw refundError('appliedMismatch');
  }
  if (input.occurredLocalDate > localDateOf(c.issuedAt, input.occurredTz)) {
    throw refundError('future');
  }
  const applied = appliedOf(input, wallet.currency, income.currency);
  checkAgainstOriginal(state, input, applied, income);
  const refund: Refund = {
    id: input.refundId,
    ownerId: income.ownerId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: INCOME_TRANSACTION_RETURN_SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    ...whenOf(input),
    walletId: wallet.id,
    amountMinor: input.amountMinor,
    currency: wallet.currency,
    appliedAmountMinor: applied,
    appliedCurrency: income.currency,
    rate: input.rate,
    rateDate: input.rateDate,
    originalTransactionId: income.id,
    categoryId: null,
    note: input.note,
    affectsBalance: income.affectsBalance,
    inReports: income.inReports,
    status: 'posted',
    returnsIncome: true,
    ...(input.lines === null ? {} : { returnLines: input.lines }),
  };
  p.post(wallet, {
    schemaVersion: INCOME_RETURN_ENTRY_SCHEMA_VERSION,
    deltaMinor: checkedSubtract(0, input.amountMinor),
    entryType: 'INCOME_RETURN',
    sourceType: 'refund',
    sourceId: refund.id,
    affectsBalance: income.affectsBalance,
    inReports: income.inReports,
    ...whenOf(input),
  });
  p.draft.refunds.push(refund);
}

/**
 * ADR-050 (EP-116, safeguard 3): after any command, a split income's returns still fit its lines
 * (each line at or above what was returned of it), and a return of a single-category income holds
 * no lines. Checked on the state the command would leave, whatever it changed.
 */
function checkReturnedIncomeLines(state: LedgerState, draft: Posting['draft']): void {
  const ids = new Set<Uuid>();
  for (const t of draft.transactions) if (t.kind === 'income') ids.add(t.id);
  for (const r of draft.refunds) {
    if (r.returnsIncome === true && r.originalTransactionId !== null) {
      ids.add(r.originalTransactionId);
    }
  }
  if (ids.size === 0) return;
  const refunds = new Map(state.refunds);
  for (const r of draft.refunds) refunds.set(r.id, r);
  for (const id of ids) {
    const income =
      [...draft.transactions].reverse().find((t) => t.id === id) ?? state.transactions.get(id);
    if (!income) continue;
    const returns = [...refunds.values()].filter(
      (r) => r.returnsIncome === true && r.originalTransactionId === id && r.status === 'posted',
    );
    if (returns.length === 0) continue;
    if (checkIncomeReturnLines(income, returns) !== null) {
      throw refundError('incomeReturnLines');
    }
  }
}

/**
 * EP-113 (P2): no command may leave an active income return above what its payment paid of the
 * charge, whatever it changed: a payment voided (R10), a charge corrected, waived or voided, the
 * debt voided. Checked on the state the command would leave.
 */
function checkIncomeReturns(state: LedgerState, draft: Posting['draft']): void {
  const debtIds = new Set<Uuid>();
  for (const d of draft.debts) debtIds.add(d.id);
  for (const s of draft.debtSettlements) debtIds.add(s.debtId);
  for (const r of draft.refunds) if (r.againstDebtId !== undefined) debtIds.add(r.againstDebtId);
  if (debtIds.size === 0) return;
  const refunds = new Map(state.refunds);
  for (const r of draft.refunds) refunds.set(r.id, r);
  const settlements = new Map(state.debtSettlements);
  for (const s of draft.debtSettlements) settlements.set(s.id, s);
  for (const debtId of debtIds) {
    const debt = [...draft.debts].reverse().find((d) => d.id === debtId) ?? state.debts.get(debtId);
    if (!debt) continue;
    if (activeIncomeReturns(debtId, refunds.values()).length === 0) continue;
    const own = [...settlements.values()].filter((s) => s.debtId === debtId);
    if (strandedReturns(debt, own, refunds.values()).length > 0) {
      throw refundError('incomeReturnProtected');
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Purchases paid from several wallets (EP-017; ADR-022, ADR-052). The group holds no money: its
// payments are ordinary expenses, written with it in one command and one key (D8, D9).
// ---------------------------------------------------------------------------------------------

/** Every rejection names its problem, so the application can show the right message. */
function groupError(problem: string): DomainError {
  return new DomainError('VALIDATION_ERROR', `group:${problem}`);
}

/** The purchase's category lines: its split, or its one category for the whole amount. */
function purchaseLines(
  input: { categoryId: Uuid | null; allocations?: Transaction['allocations'] },
  totalMinor: number,
): PurchaseLine[] {
  checkAllocations({ ...input, amountMinor: totalMinor });
  if (input.allocations !== undefined) {
    return input.allocations.map((l) => ({
      categoryId: l.categoryId,
      amountMinor: l.amountMinor,
      note: l.note,
    }));
  }
  if (input.categoryId === null) throw groupError('category');
  return [{ categoryId: input.categoryId, amountMinor: totalMinor, note: null }];
}

function existingGroup(state: LedgerState, id: Uuid): TransactionGroup {
  const group = state.transactionGroups.get(id);
  if (!group || group.deletedAt !== null)
    throw new DomainError('NOT_FOUND', `group ${id} not found`);
  if (group.status === 'void') throw groupError('void');
  return group;
}

/** Live payments of a purchase, in a stable order. */
function livePayments(state: LedgerState, groupId: Uuid): Transaction[] {
  return [...state.transactions.values()]
    .filter((t) => t.groupId === groupId && t.status === 'posted')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function recordGroup(p: Posting, state: LedgerState, c: RecordGroupCommand): void {
  const input = c.payload;
  if (state.transactionGroups.has(input.groupId)) throw groupError('exists');
  if (new Set(input.payments.map((x) => x.transactionId)).size !== input.payments.length) {
    throw groupError('payments');
  }
  if (new Set(input.payments.map((x) => x.walletId)).size !== input.payments.length) {
    throw groupError('sameWallet');
  }
  for (const pay of input.payments) checkNewTransaction(state, pay.transactionId);
  const wallets = input.payments.map((x) => p.activeWallet(x.walletId));
  const first = wallets[0] as Wallet;
  if (wallets.some((w) => w.currency !== first.currency)) throw groupError('currency');
  const total = input.payments.reduce((sum, x) => checkedAdd(sum, x.amountMinor), 0);
  const parts = spreadOverPayments(
    purchaseLines(input, total),
    input.payments.map((x) => x.amountMinor),
  );
  p.draft.transactionGroups.push({
    id: input.groupId,
    ownerId: first.ownerId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: TRANSACTION_GROUP_SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    currency: first.currency,
    status: 'posted',
  });
  input.payments.forEach((pay, j) => {
    const wallet = wallets[j] as Wallet;
    const record = p.transactionRecord(
      {
        transactionId: pay.transactionId,
        kind: 'expense',
        walletId: wallet.id,
        ...categoryFields(parts[j] ?? []),
        amountMinor: pay.amountMinor,
        note: input.note,
        priority: input.priority,
        affectsBalance: input.affectsBalance,
        inReports: input.inReports,
        occurredAt: input.occurredAt,
        occurredTz: input.occurredTz,
        occurredLocalDate: input.occurredLocalDate,
      },
      wallet,
      undefined,
      null,
    );
    p.postTransaction({ ...record, groupId: input.groupId }, wallet);
  });
}

/**
 * Sets every live payment's categories from the purchase's (a confirmed receipt, ADR-052), spread
 * in proportion. A category edit: it posts nothing (ADR-020). The payments named must be exactly
 * the live ones, at the versions the device saw.
 */
/**
 * The purchase's live payments, which must be exactly those the command names, at the versions
 * the device saw; otherwise another device changed one, and the command is a conflict.
 */
function seenPayments(
  state: LedgerState,
  groupId: Uuid,
  named: readonly { transactionId: Uuid; expectedVersion: number }[],
): Transaction[] {
  const live = new Map(livePayments(state, groupId).map((t) => [t.id, t]));
  if (named.length !== live.size || named.some((x) => !live.has(x.transactionId))) {
    throw new DomainError('VERSION_CONFLICT', "the purchase's payments changed");
  }
  return named.map((x) => {
    const t = live.get(x.transactionId) as Transaction;
    if (t.version !== x.expectedVersion) {
      throw new DomainError(
        'VERSION_CONFLICT',
        `expected version ${x.expectedVersion}, found ${t.version}`,
      );
    }
    return t;
  });
}

function annotateGroup(p: Posting, state: LedgerState, c: AnnotateGroupCommand): void {
  existingGroup(state, c.payload.groupId);
  const payments = seenPayments(state, c.payload.groupId, c.payload.payments);
  const total = payments.reduce((sum, t) => checkedAdd(sum, t.amountMinor), 0);
  const parts = spreadOverPayments(
    purchaseLines(c.payload, total),
    payments.map((t) => t.amountMinor),
  );
  payments.forEach((t, j) => {
    const fields = categoryFields(parts[j] ?? []);
    writeAnnotation(p, t, { ...fields, note: t.note, priority: t.priority }, c);
  });
}

/** "Delete whole purchase" (D9): voids every live payment and the group, or nothing. */
function voidGroup(p: Posting, state: LedgerState, c: VoidGroupCommand): void {
  const group = existingGroup(state, c.payload.groupId);
  p.checkVersion(group.version);
  const payments = seenPayments(state, group.id, c.payload.payments);
  if (payments.some((t) => activeRefundsOf(state, t.id).length > 0)) {
    throw refundError('originalProtected');
  }
  for (const t of payments) {
    p.reverse(t.id);
    p.draft.transactions.push(p.voided(t));
  }
  p.draft.transactionGroups.push({
    ...group,
    status: 'void',
    version: group.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

// Assets (EP-042 part 1; ADR-019, ADR-023). The asset record posts nothing; its cash moves only
// through these commands, as an `ASSET_BUY` or `ASSET_SELL` movement with the asset as subject.

/** Every rejection names its problem, so the application can show the right message. */
function assetError(problem: string): DomainError {
  return new DomainError('VALIDATION_ERROR', `asset:${problem}`);
}

function existingAsset(state: LedgerState, id: Uuid): Asset {
  const asset = state.assets.get(id);
  if (!asset || asset.deletedAt !== null) {
    throw new DomainError('NOT_FOUND', `asset ${id} not found`);
  }
  if (asset.status === 'void') throw new DomainError('VALIDATION_ERROR', `asset ${id} is void`);
  return asset;
}

function updatedAsset(asset: Asset, fields: Partial<Asset>, c: LedgerCommand): Asset {
  return {
    ...asset,
    ...fields,
    version: asset.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  };
}

/** Posts an asset's cash, in the asset's own currency (A2), with the asset as its subject. */
function postAssetMovement(
  p: Posting,
  asset: Pick<Asset, 'id' | 'currency' | 'ownerId'>,
  cash: AssetCashInput,
  purpose: 'ASSET_BUY' | 'ASSET_SELL',
  when: Pick<Asset, 'occurredAt' | 'occurredTz' | 'occurredLocalDate'>,
  previous: Movement | undefined,
): void {
  const wallet = p.activeWallet(cash.walletId);
  if (wallet.ownerId !== asset.ownerId) {
    throw new DomainError('FORBIDDEN', 'the wallet belongs to another owner');
  }
  if (wallet.currency !== asset.currency) throw assetError('currency');
  p.postMovement(
    {
      movementId: cash.movementId,
      walletId: cash.walletId,
      purpose,
      amountMinor: cash.amountMinor,
      subject: { type: 'asset', id: asset.id },
      note: null,
      occurredAt: when.occurredAt,
      occurredTz: when.occurredTz,
      occurredLocalDate: when.occurredLocalDate,
    },
    previous,
  );
}

/** Live part sales of an asset, oldest first (ADR-029). */
function livePartSales(asset: Asset): NonNullable<Asset['partSales']> {
  return (asset.partSales ?? []).filter((sale) => sale.undoneAt === null);
}

/** ADR-019: the asset and, when bought with cash, its `ASSET_BUY` movement; never an expense. */
function acquireAsset(p: Posting, state: LedgerState, c: AcquireAssetCommand): void {
  const input = c.payload;
  if (state.assets.has(input.assetId)) {
    throw new DomainError('VALIDATION_ERROR', `asset ${input.assetId} exists`);
  }
  const asset: Asset = {
    id: input.assetId,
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
    name: input.name,
    kind: input.kind,
    currency: input.currency,
    valueMinor: input.valueMinor,
    ownershipBasisPoints: input.ownershipBasisPoints,
    walletId: input.cash?.walletId ?? null,
    movementId: input.cash?.movementId ?? null,
    paidMinor: input.cash?.amountMinor ?? null,
    note: input.note,
    disposal: null,
    pastDisposals: [],
    status: 'posted',
  };
  if (input.cash) {
    checkNewMovement(state, input.cash.movementId);
    postAssetMovement(p, asset, input.cash, 'ASSET_BUY', asset, undefined);
  }
  p.draft.assets.push(asset);
}

/**
 * EP-117 (ADR-054, ADR-021): an asset bought with a loan or in installments. The asset, its down
 * payment (`ASSET_BUY`), a payable debt for the rest with no cash, and any charges, in one commit.
 * The price is never an expense; charges are, once (EP-038).
 */
function acquireFinancedAsset(
  p: Posting,
  state: LedgerState,
  c: AcquireFinancedAssetCommand,
): void {
  const input = c.payload;
  if (state.assets.has(input.assetId)) {
    throw new DomainError('VALIDATION_ERROR', `asset ${input.assetId} exists`);
  }
  if (state.debts.has(input.debtId)) {
    throw new DomainError('VALIDATION_ERROR', `debt ${input.debtId} exists`);
  }
  checkCounterparty(input);
  const paid = input.downPayment?.amountMinor ?? 0;
  // Something must be left to pay over time.
  if (paid >= input.priceMinor) throw debtError('downPaymentTooLarge');
  checkNewCharges({}, input.charges);
  const when = whenOf(input);
  const financedMinor = input.priceMinor - paid;
  const asset: Asset = {
    id: input.assetId,
    ownerId: c.actorId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    ...when,
    name: input.name,
    kind: input.kind,
    currency: input.currency,
    valueMinor: input.valueMinor,
    ownershipBasisPoints: input.ownershipBasisPoints,
    walletId: input.downPayment?.walletId ?? null,
    movementId: input.downPayment?.movementId ?? null,
    paidMinor: input.downPayment?.amountMinor ?? null,
    financing: { debtId: input.debtId, principalMinor: financedMinor },
    note: input.note,
    disposal: null,
    pastDisposals: [],
    status: 'posted',
  };
  const debt: Debt = {
    id: input.debtId,
    ownerId: c.actorId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    ...when,
    direction: 'payable',
    personId: input.personId,
    counterpartyName: input.counterpartyName,
    principalMinor: financedMinor,
    currency: input.currency,
    walletId: null,
    movementId: null,
    dueDate: input.dueDate,
    ...(input.reminderDaysBefore == null ? {} : { reminderDaysBefore: input.reminderDaysBefore }),
    note: input.debtNote,
    writeOff: null,
    status: 'posted',
    sourceAssetId: input.assetId,
    charges: input.charges.map((charge) => chargeRecord(charge, when, c.issuedAt)),
    principalCorrections: [],
  };
  if (input.downPayment) {
    checkNewMovement(state, input.downPayment.movementId);
    postAssetMovement(p, asset, input.downPayment, 'ASSET_BUY', asset, undefined);
  }
  for (const charge of input.charges) postChargeExpense(p, state, debt, charge, when);
  p.draft.assets.push(asset);
  p.draft.debts.push(debt);
}

/**
 * EP-117 (ADR-054): corrects a financed asset's price. Only the financed principal changes, with
 * no cash: the debt keeps the correction in its history and the asset's cost follows. What is
 * owed never goes below zero on any date (ADR-021, ADR-048).
 */
function correctFinancedAsset(
  p: Posting,
  state: LedgerState,
  c: CorrectFinancedAssetCommand,
): void {
  const input = c.payload;
  const asset = existingAsset(state, input.assetId);
  p.checkVersion(asset.version);
  if (asset.financing === undefined) throw assetError('notFinanced');
  if (asset.disposal !== null) throw assetError('disposed');
  const debt = existingDebt(state, asset.financing.debtId);
  if (debt.sourceAssetId !== asset.id) throw assetError('notFinanced');
  if (debt.writeOff !== null) throw debtError('writtenOff');
  checkRepaid(state, debt, input.expectedRepaidMinor);
  const paid = asset.paidMinor ?? 0;
  if (paid >= input.priceMinor) throw debtError('downPaymentTooLarge');
  const financedMinor = input.priceMinor - paid;
  if (financedMinor === asset.financing.principalMinor) throw debtError('nothingToCorrect');
  const settlements = activeSettlementsOf(state, debt.id);
  const corrected = { ...debt, principalMinor: financedMinor };
  if (outstandingOf(corrected, settlements) < 0) throw debtError('belowSettled');
  checkTimeline(corrected, settlements, corrected.occurredAt);
  if ((debt.principalCorrections ?? []).some((k) => k.id === input.correctionId)) {
    throw new DomainError('VALIDATION_ERROR', `correction ${input.correctionId} exists`);
  }
  p.draft.debts.push({
    ...corrected,
    principalCorrections: [
      ...(debt.principalCorrections ?? []),
      {
        id: input.correctionId,
        fromMinor: debt.principalMinor,
        toMinor: financedMinor,
        ...whenOf(input),
        recordedAt: c.issuedAt,
      },
    ],
    version: debt.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
  p.draft.assets.push(
    updatedAsset(asset, { financing: { ...asset.financing, principalMinor: financedMinor } }, c),
  );
}

/**
 * Fixes an acquisition's date and cash (A6). The cash movement is reversed and replaced, keeping
 * its id; adding cash posts a new one, removing it voids the old one (as `debt.revise`).
 */
function reviseAsset(p: Posting, state: LedgerState, c: ReviseAssetCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  if (existing.disposal !== null) throw assetError('disposed');
  // ADR-054: a financed asset's cash and date stay with its debt; only its correction changes them.
  if (existing.financing !== undefined) throw assetError('financed');
  const input = c.payload;
  if (input.cash && existing.movementId !== null && input.cash.movementId !== existing.movementId) {
    throw assetError('cashChanged');
  }
  const firstSale = livePartSales(existing)[0];
  if (firstSale && input.occurredLocalDate > firstSale.occurredLocalDate) {
    throw assetError('partSaleBefore');
  }
  const previous =
    existing.movementId === null ? undefined : existingMovement(state, existing.movementId);
  if (previous) p.reverse(previous.id);
  if (input.cash) {
    if (!previous) checkNewMovement(state, input.cash.movementId);
    postAssetMovement(p, existing, input.cash, 'ASSET_BUY', input, previous);
  } else if (previous) {
    p.draft.movements.push(p.voided(previous));
  }
  p.draft.assets.push(
    updatedAsset(
      existing,
      {
        walletId: input.cash?.walletId ?? null,
        movementId: input.cash?.movementId ?? null,
        paidMinor: input.cash?.amountMinor ?? null,
        // Bought with cash now: its cost is that cash, so a historical cost no longer applies.
        ...(input.cash && (existing.historicalCostMinor ?? null) !== null
          ? { historicalCostMinor: null }
          : {}),
        occurredAt: input.occurredAt,
        occurredTz: input.occurredTz,
        occurredLocalDate: input.occurredLocalDate,
      },
      c,
    ),
  );
}

/** ADR-020: name, kind, value and share at acquisition, note. Posts nothing; no change, nothing. */
function annotateAsset(p: Posting, state: LedgerState, c: AnnotateAssetCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  const { name, kind, valueMinor, ownershipBasisPoints, note } = c.payload;
  if (
    existing.name === name &&
    existing.kind === kind &&
    existing.valueMinor === valueMinor &&
    existing.ownershipBasisPoints === ownershipBasisPoints &&
    existing.note === note
  ) {
    return;
  }
  // ADR-029: a residual must stay within the value when acquired.
  if (existing.depreciation && existing.depreciation.residualMinor > valueMinor) {
    throw assetError('residual');
  }
  // ADR-029: the share at acquisition is where part sales start from, so it is fixed once one exists.
  if (
    ownershipBasisPoints !== existing.ownershipBasisPoints &&
    livePartSales(existing).length > 0
  ) {
    throw assetError('partSold');
  }
  p.draft.assets.push(
    updatedAsset(existing, { name, kind, valueMinor, ownershipBasisPoints, note }, c),
  );
}

/** A1, A3: sold for cash (an `ASSET_SELL` movement, never income) or closed with no cash. */
function disposeAsset(p: Posting, state: LedgerState, c: DisposeAssetCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  if (existing.disposal !== null) throw assetError('disposed');
  const input = c.payload;
  if (input.occurredLocalDate < existing.occurredLocalDate) throw assetError('beforeAcquired');
  const lastSale = livePartSales(existing).at(-1);
  if (lastSale && input.occurredLocalDate < lastSale.occurredLocalDate) {
    throw assetError('beforePartSale');
  }
  if (input.sale) {
    checkNewMovement(state, input.sale.movementId);
    postAssetMovement(p, existing, input.sale, 'ASSET_SELL', input, undefined);
  }
  p.draft.assets.push(
    updatedAsset(
      existing,
      {
        disposal: {
          kind: input.kind,
          occurredAt: input.occurredAt,
          occurredTz: input.occurredTz,
          occurredLocalDate: input.occurredLocalDate,
          walletId: input.sale?.walletId ?? null,
          movementId: input.sale?.movementId ?? null,
          proceedsMinor: input.sale?.amountMinor ?? null,
          note: input.note,
          recordedAt: c.issuedAt,
        },
      },
      c,
    ),
  );
}

/**
 * ADR-029: the whole price, a known cost of an asset acquired without cash, and depreciation.
 * Posts nothing; a save with nothing new does nothing.
 */
function setAssetDetails(p: Posting, state: LedgerState, c: SetAssetDetailsCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  const { totalCostMinor, historicalCostMinor, depreciation } = c.payload;
  if (existing.movementId !== null && historicalCostMinor !== null) {
    throw assetError('historicalCost');
  }
  if (depreciation && depreciation.residualMinor > existing.valueMinor) {
    throw assetError('residual');
  }
  if (
    (existing.totalCostMinor ?? null) === totalCostMinor &&
    (existing.historicalCostMinor ?? null) === historicalCostMinor &&
    JSON.stringify(existing.depreciation ?? null) === JSON.stringify(depreciation)
  ) {
    return;
  }
  p.draft.assets.push(
    updatedAsset(existing, { totalCostMinor, historicalCostMinor, depreciation }, c),
  );
}

/** ADR-029, F2: the rest of the share sold, the movement being the net of selling costs. */
function sellAllAsset(p: Posting, state: LedgerState, c: SellAllAssetCommand): void {
  const { sale, grossMinor, sellingCostsMinor, note, ...when } = c.payload;
  disposeAsset(p, state, {
    ...c,
    type: 'asset.dispose',
    payload: { assetId: c.payload.assetId, kind: 'sold', sale, note, ...whenOf(when) },
  });
  const sold = p.draft.assets.pop()!;
  p.draft.assets.push({
    ...sold,
    disposal: { ...sold.disposal!, grossMinor, sellingCostsMinor },
    // Fields inside `disposal` are a nested addition (ADR-051): an older app holds the record.
    schemaVersion: Math.max(sold.schemaVersion, ASSET_PART_SALE_SCHEMA_VERSION),
  });
}

/**
 * ADR-029: part of the user's share sold, an `ASSET_SELL` of the net proceeds (never income), with
 * the sale kept on the asset. The share held is as the device saw it; the server cannot see
 * ownership rows, so S33 also checks the history on read.
 */
function sellAssetPart(p: Posting, state: LedgerState, c: SellAssetPartCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  if (existing.disposal !== null) throw assetError('disposed');
  const input = c.payload;
  if (input.occurredLocalDate < existing.occurredLocalDate) throw assetError('beforeAcquired');
  if ((existing.partSales ?? []).some((sale) => sale.id === input.saleId)) {
    throw new DomainError('VALIDATION_ERROR', `asset sale ${input.saleId} exists`);
  }
  if (input.basisPointsSold >= input.heldBasisPoints) throw assetError('soldTooMuch');
  checkNewMovement(state, input.sale.movementId);
  postAssetMovement(p, existing, input.sale, 'ASSET_SELL', input, undefined);
  p.draft.assets.push({
    ...updatedAsset(
      existing,
      {
        partSales: [
          ...(existing.partSales ?? []),
          {
            id: input.saleId,
            occurredAt: input.occurredAt,
            occurredTz: input.occurredTz,
            occurredLocalDate: input.occurredLocalDate,
            basisPointsSold: input.basisPointsSold,
            heldBasisPoints: input.heldBasisPoints,
            walletId: input.sale.walletId,
            movementId: input.sale.movementId,
            grossMinor: input.grossMinor,
            sellingCostsMinor: input.sellingCostsMinor,
            proceedsMinor: input.sale.amountMinor,
            note: input.note,
            recordedAt: c.issuedAt,
            undoneAt: null,
          },
        ],
      },
      c,
    ),
    schemaVersion: Math.max(existing.schemaVersion, ASSET_PART_SALE_SCHEMA_VERSION),
  });
}

/** Undoes a part sale: its movement is reversed and voided, the sale kept with `undoneAt`. */
function undoAssetPartSale(p: Posting, state: LedgerState, c: UndoAssetPartSaleCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  if (existing.disposal !== null) throw assetError('disposed');
  const sale = livePartSales(existing).find((s) => s.id === c.payload.saleId);
  if (!sale) throw new DomainError('NOT_FOUND', `asset sale ${c.payload.saleId} not found`);
  const movement = existingMovement(state, sale.movementId);
  p.reverse(movement.id);
  p.draft.movements.push(p.voided(movement));
  p.draft.assets.push(
    updatedAsset(
      existing,
      {
        partSales: (existing.partSales ?? []).map((s) =>
          s.id === sale.id ? { ...s, undoneAt: c.issuedAt } : s,
        ),
      },
      c,
    ),
  );
}

/** Undoes a sale or closing: a sale's movement is reversed; the disposal stays in the history. */
function reopenAsset(p: Posting, state: LedgerState, c: ReopenAssetCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  const disposal = existing.disposal;
  if (disposal === null) throw assetError('notDisposed');
  if (disposal.movementId !== null) {
    const movement = existingMovement(state, disposal.movementId);
    p.reverse(movement.id);
    p.draft.movements.push(p.voided(movement));
  }
  p.draft.assets.push(
    updatedAsset(
      existing,
      {
        disposal: null,
        pastDisposals: [...existing.pastDisposals, { ...disposal, reopenedAt: c.issuedAt }],
      },
      c,
    ),
  );
}

/** Q1, A6: only an asset with no live cash is deleted; one bought or sold for cash is kept. */
function voidAsset(p: Posting, state: LedgerState, c: VoidAssetCommand): void {
  const existing = existingAsset(state, c.payload.assetId);
  p.checkVersion(existing.version);
  if (
    existing.movementId !== null ||
    (existing.disposal?.movementId ?? null) !== null ||
    livePartSales(existing).length > 0
  ) {
    throw assetError('hasCash');
  }
  // ADR-054: a financed asset with no down payment is voided with its debt and charges, and only
  // while no payment is active, as a financed purchase is (ADR-021).
  if (existing.financing !== undefined) {
    const debt = existingDebt(state, existing.financing.debtId);
    if (activeSettlementsOf(state, debt.id).length > 0) throw debtError('purchaseHasPayments');
    p.draft.debts.push(p.voided({ ...debt, ...voidedCharges(p, state, debt) }));
  }
  p.draft.assets.push(p.voided(existing));
}

function run(p: Posting, state: LedgerState, command: LedgerCommand): void {
  switch (command.type) {
    case 'group.record':
      return recordGroup(p, state, command);
    case 'group.annotate':
      return annotateGroup(p, state, command);
    case 'group.void':
      return voidGroup(p, state, command);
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
    case 'financedPurchase.create':
      return createFinancedPurchase(p, state, command);
    case 'financedPurchase.correct':
      return correctFinancedPurchase(p, state, command);
    case 'debt.addCharge':
      return addDebtCharge(p, state, command);
    case 'debt.voidCharge':
      return voidDebtCharge(p, state, command);
    case 'debt.rebateCharge':
      return rebateDebtCharge(p, state, command);
    case 'financedPurchase.return':
      return returnFinancedPurchase(p, state, command);
    case 'debt.forgive':
      return forgiveDebt(p, state, command);
    case 'debt.cancelForgiveness':
      return cancelForgiveness(p, state, command);
    case 'debt.addLentCharge':
      return addLentCharge(p, state, command);
    case 'debt.correctLentCharge':
      return correctLentCharge(p, state, command);
    case 'debt.waiveLentCharge':
      return waiveLentCharge(p, state, command);
    case 'debt.voidLentCharge':
      return voidLentCharge(p, state, command);
    case 'debt.returnCharge':
      return returnLentCharge(p, state, command);
    case 'income.return':
      return returnIncome(p, state, command);
    case 'debt.settleEarly':
      return settleDebtEarly(p, state, command);
    case 'asset.acquire':
      return acquireAsset(p, state, command);
    case 'asset.acquireFinanced':
      return acquireFinancedAsset(p, state, command);
    case 'asset.correctFinanced':
      return correctFinancedAsset(p, state, command);
    case 'asset.revise':
      return reviseAsset(p, state, command);
    case 'asset.annotate':
      return annotateAsset(p, state, command);
    case 'asset.dispose':
      return disposeAsset(p, state, command);
    case 'asset.reopen':
      return reopenAsset(p, state, command);
    case 'asset.void':
      return voidAsset(p, state, command);
    case 'asset.setDetails':
      return setAssetDetails(p, state, command);
    case 'asset.sellAll':
      return sellAllAsset(p, state, command);
    case 'asset.sellPart':
      return sellAssetPart(p, state, command);
    case 'asset.undoPartSale':
      return undoAssetPartSale(p, state, command);
    case 'holding.buy':
      return buyHolding(p, state, command);
    case 'holding.sell':
      return sellHolding(p, state, command);
    case 'holding.voidTrade':
      return voidHoldingTrade(p, state, command);
    case 'holding.annotate':
      return annotateHolding(p, state, command);
    case 'holding.void':
      return voidHolding(p, state, command);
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
    // EP-115: a retry issued later is still the same command (isRetryOf).
    if (prior.fingerprint === print || isRetryOf(command, prior)) {
      return { state, outcome: prior.outcome, replayed: true };
    }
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
    checkIncomeReturns(state, draft);
    checkReturnedIncomeLines(state, draft);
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

  // EP-038 (D12): records with EP-038 fields are stored at the schema versions that make an
  // older app read them as newer (read-only).
  draft.transactions = draft.transactions.map((t) =>
    t.financedByDebtId !== undefined || t.debtCharge !== undefined
      ? { ...t, schemaVersion: Math.max(t.schemaVersion, FINANCED_SCHEMA_VERSION) }
      : t,
  );
  draft.debts = draft.debts.map((d) => ({ ...d, schemaVersion: debtSchemaVersion(d) }));
  // EP-117 (ADR-054): a financed asset is stored at the version an older app holds.
  draft.assets = draft.assets.map((a) =>
    a.financing === undefined
      ? a
      : { ...a, schemaVersion: Math.max(a.schemaVersion, ASSET_FINANCED_SCHEMA_VERSION) },
  );
  // ADR-048: refunds off what is owed or from a Return, and payments with a charge part.
  draft.refunds = draft.refunds.map((r) =>
    r.returnsIncome === true
      ? {
          ...r,
          schemaVersion: Math.max(
            r.schemaVersion,
            r.originalTransactionId === null
              ? INCOME_RETURN_SCHEMA_VERSION
              : INCOME_TRANSACTION_RETURN_SCHEMA_VERSION,
          ),
        }
      : r.againstDebtId !== undefined || r.returnGroupId !== undefined
        ? { ...r, schemaVersion: Math.max(r.schemaVersion, ADR048_REFUND_SCHEMA_VERSION) }
        : r,
  );
  draft.debtSettlements = draft.debtSettlements.map((d) =>
    d.chargeMinor !== undefined
      ? { ...d, schemaVersion: Math.max(d.schemaVersion, ADR048_SETTLEMENT_SCHEMA_VERSION) }
      : d,
  );
  const outcome: LedgerSuccess = {
    ok: true,
    entries: draft.entries,
    transactions: draft.transactions,
    transfers: draft.transfers,
    movements: draft.movements,
    refunds: draft.refunds,
    ...(draft.debts.length > 0 ? { debts: draft.debts } : {}),
    ...(draft.debtSettlements.length > 0 ? { debtSettlements: draft.debtSettlements } : {}),
    ...(draft.transactionGroups.length > 0 ? { transactionGroups: draft.transactionGroups } : {}),
    ...(draft.assets.length > 0 ? { assets: draft.assets } : {}),
    ...(draft.holdings.length > 0 ? { holdings: draft.holdings } : {}),
    ...(draft.holdingTrades.length > 0 ? { holdingTrades: draft.holdingTrades } : {}),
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
  const transactionGroups = new Map(state.transactionGroups);
  for (const g of draft.transactionGroups) transactionGroups.set(g.id, g);
  const assets = new Map(state.assets);
  for (const a of draft.assets) assets.set(a.id, a);
  const holdings = new Map(state.holdings);
  for (const h of draft.holdings) holdings.set(h.id, h);
  const holdingTrades = new Map(state.holdingTrades);
  for (const t of draft.holdingTrades) holdingTrades.set(t.id, t);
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
      transactionGroups,
      assets,
      holdings,
      holdingTrades,
      entries,
      processed,
    },
    outcome,
    replayed: false,
  };
}

// Gold holdings (EP-043; ADR-023, ADR-031). A holding and its trades are written only by these
// commands; each trade posts its `HOLDING_BUY` or `HOLDING_SELL` movement with the holding as its
// subject, in the same command, so a trade never exists without its cash or the cash without it.

function holdingError(problem: string): DomainError {
  return new DomainError('VALIDATION_ERROR', `holding:${problem}`);
}

function existingHolding(state: LedgerState, id: Uuid): Holding {
  const holding = state.holdings.get(id);
  if (!holding || holding.deletedAt !== null) {
    throw new DomainError('NOT_FOUND', `holding ${id} not found`);
  }
  if (holding.status === 'void') throw holdingError('deleted');
  return holding;
}

function tradesOf(state: LedgerState, holdingId: Uuid, extra: readonly HoldingTrade[] = []) {
  const byId = new Map<Uuid, HoldingTrade>();
  for (const t of state.holdingTrades.values()) if (t.holdingId === holdingId) byId.set(t.id, t);
  for (const t of extra) byId.set(t.id, t);
  return [...byId.values()];
}

/** No date may hold less than was sold, after this command (ADR-031, Q3, owner 2026-12-21). */
function checkPosition(state: LedgerState, holdingId: Uuid, extra: readonly HoldingTrade[]): void {
  if (isOversold(holdingPosition(tradesOf(state, holdingId, extra)))) {
    throw holdingError('oversold');
  }
}

function newTrade(
  p: Posting,
  state: LedgerState,
  c: BuyHoldingCommand | SellHoldingCommand,
  holding: Holding,
): HoldingTrade {
  const input = c.payload;
  if (state.holdingTrades.has(input.tradeId)) {
    throw new DomainError('VALIDATION_ERROR', `trade ${input.tradeId} exists`);
  }
  checkNewMovement(state, input.cash.movementId);
  const wallet = p.activeWallet(input.cash.walletId);
  if (wallet.ownerId !== holding.ownerId) {
    throw new DomainError('FORBIDDEN', 'the wallet belongs to another owner');
  }
  // Q4: a wallet in the cost currency needs no conversion; any other needs one, confirmed.
  if ((wallet.currency === holding.currency) !== (input.conversion === null)) {
    throw holdingError('conversion');
  }
  postHoldingMovement(
    p,
    holding,
    input.cash,
    c.type === 'holding.buy' ? 'HOLDING_BUY' : 'HOLDING_SELL',
    input,
  );
  return {
    id: input.tradeId,
    ownerId: holding.ownerId,
    createdAt: c.issuedAt,
    updatedAt: c.issuedAt,
    schemaVersion: SCHEMA_VERSION,
    version: 0,
    deletedAt: null,
    deviceId: c.deviceId,
    occurredAt: input.occurredAt,
    occurredTz: input.occurredTz,
    occurredLocalDate: input.occurredLocalDate,
    holdingId: holding.id,
    side: c.type === 'holding.buy' ? 'buy' : 'sell',
    grams: input.grams,
    enteredWeight: input.enteredWeight,
    enteredUnit: input.enteredUnit,
    walletId: wallet.id,
    movementId: input.cash.movementId,
    amountMinor: input.cash.amountMinor,
    purchase: c.type === 'holding.buy' ? c.payload.purchase : null,
    sale: c.type === 'holding.sell' ? c.payload.sale : null,
    conversion: input.conversion,
    note: input.note,
    status: 'posted',
  };
}

function postHoldingMovement(
  p: Posting,
  holding: Holding,
  cash: HoldingCashInput,
  purpose: 'HOLDING_BUY' | 'HOLDING_SELL',
  when: Pick<HoldingTrade, 'occurredAt' | 'occurredTz' | 'occurredLocalDate'>,
): void {
  p.postMovement(
    {
      movementId: cash.movementId,
      walletId: cash.walletId,
      purpose,
      amountMinor: cash.amountMinor,
      subject: { type: 'holding', id: holding.id },
      note: null,
      occurredAt: when.occurredAt,
      occurredTz: when.occurredTz,
      occurredLocalDate: when.occurredLocalDate,
    },
    undefined,
  );
}

/** A purchase, creating the holding when it is the first (ADR-031); never an expense. */
function buyHolding(p: Posting, state: LedgerState, c: BuyHoldingCommand): void {
  const input = c.payload;
  let holding: Holding;
  if (input.holding !== null) {
    if (state.holdings.has(input.holdingId)) {
      throw new DomainError('VALIDATION_ERROR', `holding ${input.holdingId} exists`);
    }
    // One live holding per form, purity and cost currency (ADR-031): never merged by accident.
    for (const other of state.holdings.values()) {
      if (
        other.ownerId === c.actorId &&
        other.status === 'posted' &&
        other.deletedAt === null &&
        other.form === input.holding.form &&
        other.currency === input.holding.currency &&
        samePurity(other.purity, input.holding.purity)
      ) {
        throw holdingError('duplicate');
      }
    }
    holding = {
      id: input.holdingId,
      ownerId: c.actorId,
      createdAt: c.issuedAt,
      updatedAt: c.issuedAt,
      schemaVersion: SCHEMA_VERSION,
      version: 0,
      deletedAt: null,
      deviceId: c.deviceId,
      kind: 'gold',
      name: input.holding.name,
      form: input.holding.form,
      purity: input.holding.purity,
      currency: input.holding.currency,
      note: input.holding.note,
      status: 'posted',
    };
    p.draft.holdings.push(holding);
  } else {
    holding = existingHolding(state, input.holdingId);
  }
  const trade = newTrade(p, state, c, holding);
  // A back-dated purchase only adds, so it never oversells; checked anyway.
  checkPosition(state, holding.id, [trade]);
  p.draft.holdingTrades.push(trade);
}

/** A sale of at most what is held on its date and every later one (ADR-031); never income. */
function sellHolding(p: Posting, state: LedgerState, c: SellHoldingCommand): void {
  const holding = existingHolding(state, c.payload.holdingId);
  const trade = newTrade(p, state, c, holding);
  checkPosition(state, holding.id, [trade]);
  p.draft.holdingTrades.push(trade);
}

/** Voids a trade and reverses its movement (Q3); the trade is kept, marked void. */
function voidHoldingTrade(p: Posting, state: LedgerState, c: VoidHoldingTradeCommand): void {
  const holding = existingHolding(state, c.payload.holdingId);
  const trade = state.holdingTrades.get(c.payload.tradeId);
  if (!trade || trade.holdingId !== holding.id || trade.deletedAt !== null) {
    throw new DomainError('NOT_FOUND', `trade ${c.payload.tradeId} not found`);
  }
  if (trade.status === 'void') throw holdingError('tradeVoid');
  p.checkVersion(trade.version);
  const voided = p.voided(trade);
  // Voiding a purchase must not leave a later sale above what is held (Q3).
  checkPosition(state, holding.id, [voided]);
  const movement = existingMovement(state, trade.movementId);
  p.reverse(movement.id);
  p.draft.movements.push(p.voided(movement));
  p.draft.holdingTrades.push(voided);
}

/** Name and note; posts nothing (ADR-020). */
function annotateHolding(p: Posting, state: LedgerState, c: AnnotateHoldingCommand): void {
  const holding = existingHolding(state, c.payload.holdingId);
  p.checkVersion(holding.version);
  p.draft.holdings.push({
    ...holding,
    name: c.payload.name,
    note: c.payload.note,
    version: holding.version + 1,
    updatedAt: c.issuedAt,
    deviceId: c.deviceId,
  });
}

/** Deletes a holding with no live trade (Q3). Its voided trades and their history stay. */
function voidHolding(p: Posting, state: LedgerState, c: VoidHoldingCommand): void {
  const holding = existingHolding(state, c.payload.holdingId);
  p.checkVersion(holding.version);
  if (liveTrades(tradesOf(state, holding.id)).length > 0) throw holdingError('hasTrades');
  p.draft.holdings.push(p.voided(holding));
}
