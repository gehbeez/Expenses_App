import type {
  ErrorCode,
  LedgerCommand,
  LedgerEntry,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  emptyLedger,
  isRetryOf,
  type ApplyResult,
  type IdGenerator,
  type LedgerState,
  type LedgerSuccess,
  type ProcessedCommand,
  type WalletDayTotal,
  walletDayTotalsOf,
} from '@expense-planner/domain';
import { loadScopedState } from './ledgerScope.ts';
import { StoreError, readAll, type LocalStore, type Page, type StoreTx } from './store.ts';

/** Bumped by every ledger commit; a commit based on an older revision is stale. */
export const LEDGER_REVISION = 'ledger.revision';
/**
 * New financial records since the last export, for the web export reminder (EP-005, EP-035):
 * transactions, transfers, movements and refunds. A transfer and its fee count once. Reversals, revisions
 * and retries add nothing.
 */
export const TRANSACTIONS_SINCE_EXPORT = 'export.transactionsSinceExport';

export interface LoadedLedger {
  state: LedgerState;
  revision: number;
}

export type CommitResult =
  | { status: 'committed'; result: ApplyResult; ledger: LoadedLedger }
  | { status: 'replayed' | 'rejected'; result: ApplyResult; ledger: LoadedLedger };

async function readEntries(tx: StoreTx, ownerId: Uuid): Promise<LedgerEntry[]> {
  const all: LedgerEntry[] = [];
  let after: string | null = null;
  do {
    const page: Page<LedgerEntry> = await tx.listEntries({ ownerId, after, limit: 1000 });
    all.push(...page.items);
    after = page.next;
  } while (after !== null);
  return all;
}

/**
 * The owner's daily totals (ADR-037), rebuilt from the ledger first when their entry count differs
 * from the ledger's: empty after the migration, or behind after a write that bypassed
 * `appendEntries`. The ledger stays the source of truth.
 */
export async function readWalletDayTotals(tx: StoreTx, ownerId: Uuid): Promise<WalletDayTotal[]> {
  const stored = await tx.listWalletDayTotals(ownerId);
  const counted = stored.reduce((total, t) => total + t.entryCount, 0);
  if (counted === (await tx.countEntries(ownerId))) return stored;
  const rebuilt = walletDayTotalsOf(await readEntries(tx, ownerId));
  await tx.replaceWalletDayTotals(ownerId, rebuilt);
  return rebuilt;
}

/** Rebuilds the owner's daily totals from the ledger (ADR-037), after held-out entries change. */
export async function rebuildWalletDayTotals(tx: StoreTx, ownerId: Uuid): Promise<void> {
  await tx.replaceWalletDayTotals(ownerId, walletDayTotalsOf(await readEntries(tx, ownerId)));
}

async function revisionOf(tx: StoreTx): Promise<number> {
  return Number((await tx.getMeta(LEDGER_REVISION)) ?? '0');
}

/**
 * Marks every loaded ledger as stale. Called by writes that change what the engine may
 * post, such as archiving or deleting a wallet.
 */
export async function bumpLedgerRevision(tx: StoreTx): Promise<void> {
  await tx.setMeta(LEDGER_REVISION, String((await revisionOf(tx)) + 1));
}

export interface ApplyOptions {
  /** Saved in the same transaction as the command, which must then succeed (EP-007). */
  newWallet?: Wallet;
}

export interface CommitOptions extends ApplyOptions {
  /**
   * Ledger entry ids for this command instead of random ones: a generated posting derives them
   * from its occurrence (ADR-027).
   */
  ids?: IdGenerator;
  /**
   * Runs in the commit's transaction after the command is saved, or after a replay finds it
   * already processed, so a record that goes with the posting is never written without it.
   * Throwing rolls back the whole commit.
   */
  alongside?: (tx: StoreTx, outcome: LedgerSuccess) => Promise<void>;
}

export interface LedgerStoreOptions {
  /**
   * For tests: each commit also runs against the full ledger, and throws if the outcome differs
   * from the scoped one, so a command that reads something outside its scope is caught (EP-037).
   */
  compareWithFullLedger?: boolean;
}

export type ScopedCommit =
  | { status: 'committed' | 'replayed'; outcome: LedgerSuccess }
  | {
      status: 'rejected';
      code: ErrorCode;
      message: string;
    };

/** Hands out the ids of the first run again, so a second run of a command can be compared. */
function recordingIds(ids: IdGenerator): {
  recorder: IdGenerator;
  used: readonly string[];
  replay: () => IdGenerator;
} {
  const used: string[] = [];
  return {
    used,
    recorder: {
      newId: () => {
        const id = ids.newId();
        used.push(id);
        return id;
      },
    },
    replay: () => {
      let next = 0;
      return {
        newId: () => {
          const id = used[next];
          next += 1;
          if (id === undefined) throw new Error('the full-ledger run used more ids');
          return id;
        },
      };
    },
  };
}

/**
 * Persists the EP-006 ledger engine. Commands are applied to a state loaded from the
 * store and written back in one transaction. Inside that transaction the stored
 * revision must still match the one the state was loaded at; otherwise another tab or
 * process committed first, so the ledger is reloaded and the command applied again.
 */
export class LedgerStore {
  constructor(
    private readonly store: LocalStore,
    private readonly ownerId: Uuid,
    private readonly ids: IdGenerator,
    private readonly options: LedgerStoreOptions = {},
  ) {}

  /**
   * Commits a command in one transaction, reading only what it needs: its records, and wallet
   * balances from the daily totals (ADR-037). A command already processed commits nothing and
   * returns its first outcome. Reading inside the transaction means no other commit can come
   * between the read and the write. Rejected commands write nothing.
   */
  commit(
    command: LedgerCommand,
    { newWallet, ids, alongside }: CommitOptions = {},
  ): Promise<ScopedCommit> {
    return this.store.transaction(async (tx) => {
      const done = await tx.getCommand(command.idempotencyKey);
      if (done) {
        // EP-115: the same key with a different command is refused, with nothing written and
        // nothing run alongside it; only a genuine retry replays the first outcome.
        if (!isRetryOf(command, done)) {
          return {
            status: 'rejected',
            code: 'IDEMPOTENCY_REPLAY',
            message: 'idempotency key reused with a different command',
          };
        }
        if (done.outcome.ok) await alongside?.(tx, done.outcome);
        return { status: 'replayed', outcome: done.outcome };
      }
      const scoped = await loadScopedState(tx, this.ownerId, command, readWalletDayTotals);
      const wallets = new Map(scoped.wallets);
      if (newWallet) wallets.set(newWallet.id, newWallet);
      const { recorder, used, replay } = recordingIds(ids ?? this.ids);
      const result = applyLedgerCommand({ ...scoped, wallets }, command, recorder);
      if (this.options.compareWithFullLedger) {
        const full = await this.loadIn(tx);
        const fullWallets = new Map(full.state.wallets);
        if (newWallet) fullWallets.set(newWallet.id, newWallet);
        const expected = applyLedgerCommand(
          { ...full.state, wallets: fullWallets },
          command,
          replay(),
        );
        const a = JSON.stringify(expected.outcome);
        const b = JSON.stringify(result.outcome);
        if (a !== b) {
          throw new Error(`${command.type}: scoped outcome differs.\nfull: ${a}\nscoped: ${b}`);
        }
      }
      const { outcome } = result;
      if (!outcome.ok) return { status: 'rejected', code: outcome.code, message: outcome.message };
      await this.persist(tx, result, command, newWallet);
      tx.noteCommand?.(command, used);
      await tx.setMeta(LEDGER_REVISION, String((await revisionOf(tx)) + 1));
      await alongside?.(tx, outcome);
      return { status: 'committed', outcome };
    });
  }

  /** Writes a successful command's records and entries, in the caller's transaction. */
  private async persist(
    tx: StoreTx,
    result: ApplyResult,
    command: LedgerCommand,
    newWallet: Wallet | undefined,
  ): Promise<void> {
    const { outcome } = result;
    if (!outcome.ok) throw new Error('only a successful command can be saved');
    if (newWallet) await tx.put('wallets', newWallet, null);
    // EP-017: a purchase's group is written with its payments, in the same transaction.
    for (const g of outcome.transactionGroups ?? []) {
      await tx.put('transaction_groups', g, g.version === 0 ? null : g.version - 1);
    }
    // EP-042: an asset is written with its cash movements, in the same transaction.
    for (const a of outcome.assets ?? []) {
      await tx.put('assets', a, a.version === 0 ? null : a.version - 1);
    }
    // EP-043: a holding and its trades, with their cash movements, in the same transaction.
    for (const h of outcome.holdings ?? []) {
      await tx.put('holdings', h, h.version === 0 ? null : h.version - 1);
    }
    for (const t of outcome.holdingTrades ?? []) {
      await tx.put('holding_trades', t, t.version === 0 ? null : t.version - 1);
    }
    for (const t of outcome.transactions) {
      await tx.put('transactions', t, t.version === 0 ? null : t.version - 1);
    }
    for (const t of outcome.transfers) {
      await tx.put('transfers', t, t.version === 0 ? null : t.version - 1);
    }
    for (const m of outcome.movements) {
      await tx.put('movements', m, m.version === 0 ? null : m.version - 1);
    }
    const refunds = outcome.refunds ?? [];
    for (const r of refunds) {
      await tx.put('refunds', r, r.version === 0 ? null : r.version - 1);
    }
    for (const d of outcome.debts ?? []) {
      await tx.put('debts', d, d.version === 0 ? null : d.version - 1);
    }
    for (const s of outcome.debtSettlements ?? []) {
      await tx.put('debt_settlements', s, s.version === 0 ? null : s.version - 1);
    }
    await tx.appendEntries(outcome.entries);
    await tx.appendRevisions(outcome.revisions);
    const applied = result.state.processed.get(command.idempotencyKey);
    if (!applied) throw new Error('ledger engine did not record the command');
    await tx.putCommand({ key: command.idempotencyKey, ...applied });
    const created = [
      ...outcome.transactions.filter((t) => t.transferId === null),
      ...outcome.transfers,
      ...outcome.movements,
      ...refunds,
    ].filter((r) => r.version === 0).length;
    if (created > 0) {
      const count = Number((await tx.getMeta(TRANSACTIONS_SINCE_EXPORT)) ?? '0');
      await tx.setMeta(TRANSACTIONS_SINCE_EXPORT, String(count + created));
    }
  }

  async load(): Promise<LoadedLedger> {
    return this.store.transaction(async (tx) => this.loadIn(tx));
  }

  private async loadIn(tx: StoreTx): Promise<LoadedLedger> {
    const state = emptyLedger(await readAll(tx, 'wallets', this.ownerId));
    const transactions = new Map(
      (await readAll(tx, 'transactions', this.ownerId)).map((t) => [t.id, t]),
    );
    const transfers = new Map((await readAll(tx, 'transfers', this.ownerId)).map((t) => [t.id, t]));
    const movements = new Map((await readAll(tx, 'movements', this.ownerId)).map((m) => [m.id, m]));
    const refunds = new Map((await readAll(tx, 'refunds', this.ownerId)).map((r) => [r.id, r]));
    const debts = new Map((await readAll(tx, 'debts', this.ownerId)).map((d) => [d.id, d]));
    const debtSettlements = new Map(
      (await readAll(tx, 'debt_settlements', this.ownerId)).map((s) => [s.id, s]),
    );
    const transactionGroups = new Map(
      (await readAll(tx, 'transaction_groups', this.ownerId)).map((g) => [g.id, g]),
    );
    const assets = new Map((await readAll(tx, 'assets', this.ownerId)).map((a) => [a.id, a]));
    const holdings = new Map((await readAll(tx, 'holdings', this.ownerId)).map((h) => [h.id, h]));
    const holdingTrades = new Map(
      (await readAll(tx, 'holding_trades', this.ownerId)).map((t) => [t.id, t]),
    );
    return {
      state: {
        ...state,
        transactionGroups,
        assets,
        holdings,
        holdingTrades,
        transactions,
        transfers,
        movements,
        refunds,
        debts,
        debtSettlements,
        entries: await readEntries(tx, this.ownerId),
      },
      revision: await revisionOf(tx),
    };
  }

  /**
   * Applies a command against `ledger` and saves the outcome atomically. Retries once
   * from a fresh load if the ledger was stale. Rejected commands write nothing.
   */
  async apply(
    ledger: LoadedLedger,
    command: LedgerCommand,
    options: ApplyOptions = {},
  ): Promise<CommitResult> {
    const first = await this.tryCommit(ledger, command, options);
    if (first !== 'stale') return first;
    const second = await this.tryCommit(await this.load(), command, options);
    if (second === 'stale') throw new Error('ledger changed twice during one commit');
    return second;
  }

  private tryCommit(
    ledger: LoadedLedger,
    command: LedgerCommand,
    { newWallet }: ApplyOptions,
  ): Promise<CommitResult | 'stale'> {
    return this.store.transaction(async (tx) => {
      if ((await revisionOf(tx)) !== ledger.revision) return 'stale';
      // Processed commands are looked up in storage, so replays work after a restart.
      const stored = await tx.getCommand(command.idempotencyKey);
      const processed = new Map<string, ProcessedCommand>(
        stored ? [[stored.key, { fingerprint: stored.fingerprint, outcome: stored.outcome }]] : [],
      );
      const wallets = new Map(ledger.state.wallets);
      if (newWallet) wallets.set(newWallet.id, newWallet);
      const { recorder, used } = recordingIds(this.ids);
      const result = applyLedgerCommand({ ...ledger.state, wallets, processed }, command, recorder);
      const state: LedgerState = { ...result.state, processed: new Map() };
      if (result.replayed || !result.outcome.ok) {
        return {
          status: result.replayed ? 'replayed' : 'rejected',
          result,
          ledger: { state, revision: ledger.revision },
        } as const;
      }

      await this.persist(tx, result, command, newWallet);
      tx.noteCommand?.(command, used);
      const revision = ledger.revision + 1;
      await tx.setMeta(LEDGER_REVISION, String(revision));
      return { status: 'committed', result, ledger: { state, revision } } as const;
    });
  }
}

/**
 * Commits a ledger command once per idempotency key (EP-009, EP-010). A retry carries a
 * later `issuedAt` (and may carry new record ids), so applying it again would be rejected
 * as a different command: when the key was already processed, nothing is applied and the
 * first commit's outcome is returned. Rejections become StoreErrors with the ledger's code.
 */
export async function commitOnce(
  ledger: LedgerStore,
  command: LedgerCommand,
  options: CommitOptions = {},
): Promise<{ replayed: boolean; outcome: LedgerSuccess }> {
  const result = await ledger.commit(command, options);
  if (result.status === 'rejected') throw new StoreError(result.code, result.message);
  return { replayed: result.status === 'replayed', outcome: result.outcome };
}
