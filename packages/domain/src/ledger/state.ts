import type {
  Asset,
  Debt,
  Holding,
  HoldingTrade,
  DebtSettlement,
  ErrorCode,
  LedgerCommand,
  LedgerEntry,
  MinorAmount,
  Movement,
  Refund,
  RecordRevision,
  Transaction,
  TransactionGroup,
  Transfer,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';

/**
 * Reference model of one owner's ledger (EP-006). Storage adapters (EP-005, EP-007)
 * persist the same data and call the same posting functions. Wallets are created by
 * the wallet repository; the ledger only reads them.
 */
export interface LedgerState {
  readonly wallets: ReadonlyMap<Uuid, Wallet>;
  readonly transactions: ReadonlyMap<Uuid, Transaction>;
  readonly transfers: ReadonlyMap<Uuid, Transfer>;
  readonly movements: ReadonlyMap<Uuid, Movement>;
  readonly refunds: ReadonlyMap<Uuid, Refund>;
  /** EP-016: debts and their payments (ADR-004). Records outside the ledger; their movements post. */
  readonly debts: ReadonlyMap<Uuid, Debt>;
  readonly debtSettlements: ReadonlyMap<Uuid, DebtSettlement>;
  /** EP-017: purchases paid from several wallets (ADR-022); they hold no money. */
  readonly transactionGroups: ReadonlyMap<Uuid, TransactionGroup>;
  /** EP-042: assets (ADR-019, ADR-023). Records outside the ledger; their cash movements post. */
  readonly assets: ReadonlyMap<Uuid, Asset>;
  /** EP-043: gold holdings and their trades (ADR-031); the trades' cash movements post. */
  readonly holdings: ReadonlyMap<Uuid, Holding>;
  /** Every trade of each holding a command reads, voided ones included. */
  readonly holdingTrades: ReadonlyMap<Uuid, HoldingTrade>;
  /** Append-only. Entries are never changed or removed. */
  readonly entries: readonly LedgerEntry[];
  /**
   * Balances before this command, when `entries` holds only the records the command reads
   * (EP-037). Absent means `entries` is the whole ledger.
   */
  readonly walletBalances?: ReadonlyMap<Uuid, MinorAmount>;
  /** Applied commands by idempotency key (ADR-007 keeps them at least 90 days). */
  readonly processed: ReadonlyMap<string, ProcessedCommand>;
}

export interface ProcessedCommand {
  readonly fingerprint: string;
  readonly outcome: LedgerSuccess;
}

export interface NegativeBalanceWarning {
  readonly code: 'NEGATIVE_BALANCE';
  readonly walletId: Uuid;
  readonly balanceMinor: MinorAmount;
}

export interface LedgerSuccess {
  readonly ok: true;
  readonly entries: readonly LedgerEntry[];
  readonly transactions: readonly Transaction[];
  readonly transfers: readonly Transfer[];
  readonly movements: readonly Movement[];
  /** Missing from an outcome stored before refunds existed (ADR-025). */
  readonly refunds?: readonly Refund[];
  /** Missing from an outcome stored before debts existed (EP-016). */
  readonly debts?: readonly Debt[];
  readonly debtSettlements?: readonly DebtSettlement[];
  /** EP-017: missing from an outcome without a purchase group. */
  readonly transactionGroups?: readonly TransactionGroup[];
  /** EP-042: missing from an outcome without an asset. */
  readonly assets?: readonly Asset[];
  /** EP-043: missing from an outcome without a holding or trade. */
  readonly holdings?: readonly Holding[];
  readonly holdingTrades?: readonly HoldingTrade[];
  /** Category and metadata changes (OD-40). Never affect money. */
  readonly revisions: readonly RecordRevision[];
  readonly warnings: readonly NegativeBalanceWarning[];
}

export interface LedgerFailure {
  readonly ok: false;
  readonly code: ErrorCode;
  readonly message: string;
}

export interface ApplyResult {
  readonly state: LedgerState;
  readonly outcome: LedgerSuccess | LedgerFailure;
  /** True when the idempotency key was already applied; state is then unchanged. */
  readonly replayed: boolean;
}

export type { LedgerCommand };

export function emptyLedger(wallets: Iterable<Wallet> = []): LedgerState {
  return {
    wallets: new Map([...wallets].map((w) => [w.id, w])),
    transactions: new Map(),
    transfers: new Map(),
    movements: new Map(),
    refunds: new Map(),
    debts: new Map(),
    debtSettlements: new Map(),
    transactionGroups: new Map(),
    assets: new Map(),
    holdings: new Map(),
    holdingTrades: new Map(),
    entries: [],
    processed: new Map(),
  };
}
