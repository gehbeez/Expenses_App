import type {
  AdjustBalanceCommand,
  CorrectOpeningCommand,
  CurrencyCode,
  IanaTimeZone,
  LedgerEntry,
  LocalDate,
  ReminderDays,
  UtcTimestamp,
  Uuid,
  Wallet,
  WalletType,
} from '@expense-planner/contracts';
import {
  bumpLedgerRevision,
  commitOnce,
  readWalletDayTotals,
  type LedgerStore,
} from '../ledgerStore.ts';
import { balanceFromDayTotals, type WalletDayTotal } from '@expense-planner/domain';
import { StoreError, readAll, type LocalStore, type Page, type StoreTx } from '../store.ts';
import { RECORD_SCHEMA_VERSION, bySortOrder, type RepositoryContext } from './context.ts';
import { cardKindFor } from './paymentCardRepository.ts';

export interface NewWallet {
  name: string;
  currency: CurrencyCode;
  type: WalletType;
  icon: string | null;
  /** Signed opening balance in minor units; posted as the OPENING entry (ADR-002). */
  openingMinor: number;
  occurredAt: UtcTimestamp;
  occurredTz: IanaTimeZone;
  occurredLocalDate: LocalDate;
}

/** Editable fields. The currency is fixed once the wallet exists (S07). */
export interface WalletChanges {
  name?: string;
  type?: WalletType;
  icon?: string | null;
  /** ADR-026: classification only; never posts or changes a balance. */
  includeInAvailableCash?: boolean;
  isRestricted?: boolean;
  /**
   * EP-041 (ADR-032): bank details and a credit wallet's terms. Null removes the field. Never a
   * full number; the terms only on a credit wallet. None of them posts or changes a balance.
   */
  bankName?: string | null;
  accountLast4?: string | null;
  creditLimitMinor?: number | null;
  statementDay?: number | null;
  paymentDueDay?: number | null;
  dueReminderDaysBefore?: ReminderDays | null;
}

const OPTIONAL_DETAILS = [
  'bankName',
  'accountLast4',
  'creditLimitMinor',
  'statementDay',
  'paymentDueDay',
  'dueReminderDaysBefore',
] as const;
const CREDIT_TERMS = [
  'creditLimitMinor',
  'statementDay',
  'paymentDueDay',
  'dueReminderDaysBefore',
] as const;

/** Applies the EP-041 fields of `changes`: a value sets the field, null removes it. */
function withDetails(wallet: Wallet, changes: WalletChanges): Wallet {
  const next: Record<string, unknown> = { ...wallet };
  for (const field of OPTIONAL_DETAILS) {
    const value = changes[field];
    if (value === undefined) continue;
    if (value === null) delete next[field];
    else next[field] = field === 'bankName' && typeof value === 'string' ? value.trim() : value;
  }
  return next as Wallet;
}

/**
 * Wallets (S06/S07, FR-001). Creating a wallet posts its OPENING entry in the same
 * transaction. Deleting is a tombstone, allowed only without transactions, transfers or movements,
 * and removes the wallet from totals; a deleted wallet can be restored (DECISIONS.md, EP-007).
 */
export class WalletRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Visible wallets in list order; deleted wallets are never listed. */
  async list(options: { includeArchived?: boolean } = {}): Promise<Wallet[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'wallets', this.ctx.ownerId));
    return all
      .filter((w) => w.deletedAt === null && (options.includeArchived || w.archivedAt === null))
      .sort(bySortOrder);
  }

  /** A wallet by id, or null if it does not exist or was deleted. */
  async get(id: Uuid): Promise<Wallet | null> {
    const wallet = await this.store.transaction((tx) => tx.get('wallets', id));
    return wallet && wallet.deletedAt === null ? wallet : null;
  }

  async create(input: NewWallet, idempotencyKey: Uuid = this.ctx.ids.newId()): Promise<Wallet> {
    // A retry with the same key (double tap, crash after commit) returns the wallet the
    // first attempt created; a new wallet id would make it a different command.
    const done = await this.store.transaction((tx) => tx.getCommand(idempotencyKey));
    if (done) {
      const createdId = done.outcome.entries[0]?.walletId;
      const existing = createdId ? await this.get(createdId) : null;
      if (!existing) throw new StoreError('NOT_FOUND', 'the wallet of this command is gone');
      return existing;
    }
    const now = this.ctx.now();
    const all = await this.store.transaction((tx) => readAll(tx, 'wallets', this.ctx.ownerId));
    const wallet: Wallet = {
      id: this.ctx.ids.newId(),
      ownerId: this.ctx.ownerId,
      createdAt: now,
      updatedAt: now,
      schemaVersion: RECORD_SCHEMA_VERSION,
      version: 0,
      deletedAt: null,
      deviceId: this.ctx.deviceId,
      name: input.name.trim(),
      currency: input.currency,
      type: input.type,
      icon: input.icon,
      sortOrder: all.reduce((max, w) => Math.max(max, w.sortOrder + 1), 0),
      archivedAt: null,
    };
    const result = await this.ledger.commit(
      {
        type: 'wallet.postOpening',
        idempotencyKey,
        actorId: this.ctx.ownerId,
        deviceId: this.ctx.deviceId,
        issuedAt: now,
        payload: {
          walletId: wallet.id,
          amountMinor: input.openingMinor,
          occurredAt: input.occurredAt,
          occurredTz: input.occurredTz,
          occurredLocalDate: input.occurredLocalDate,
        },
      },
      { newWallet: wallet },
    );
    if (result.status === 'rejected') throw new StoreError(result.code, result.message);
    return wallet;
  }

  /**
   * The user enters the real balance; the difference is posted as a reconcile ADJUSTMENT
   * (ADR-002). Returns the new balance. A retry with the same key posts nothing.
   */
  adjustBalance(
    id: Uuid,
    targetBalanceMinor: number,
    when: { occurredAt: UtcTimestamp; occurredTz: IanaTimeZone; occurredLocalDate: LocalDate },
    idempotencyKey: Uuid,
  ): Promise<number> {
    return this.applyWalletCommand(id, idempotencyKey, {
      type: 'wallet.adjustBalance',
      payload: { walletId: id, targetBalanceMinor, ...when },
    });
  }

  /**
   * The user changes the opening balance; the difference is posted as an openingCorrection
   * ADJUSTMENT dated at the opening (EP-009). Returns the new balance.
   */
  correctOpening(id: Uuid, openingMinor: number, idempotencyKey: Uuid): Promise<number> {
    return this.applyWalletCommand(id, idempotencyKey, {
      type: 'wallet.correctOpening',
      payload: { walletId: id, openingMinor },
    });
  }

  /** Daily totals of all the owner's wallets (ADR-037), checked against the ledger. */
  dayTotals(): Promise<WalletDayTotal[]> {
    return this.store.transaction((tx) => readWalletDayTotals(tx, this.ctx.ownerId));
  }

  /**
   * The wallet's ledger entries in history order: by occurrence time, then by append order,
   * so back-dated corrections sit where they happened (EP-009). Reads all entries of the
   * wallet; per-wallet volumes are small enough for R1.
   */
  async entries(walletId: Uuid): Promise<LedgerEntry[]> {
    const all = await this.store.transaction(async (tx) => {
      const found: LedgerEntry[] = [];
      let after: string | null = null;
      do {
        const page: Page<LedgerEntry> = await tx.listEntries({
          ownerId: this.ctx.ownerId,
          walletId,
          after,
          limit: 1000,
        });
        found.push(...page.items);
        after = page.next;
      } while (after !== null);
      return found;
    });
    // Stable sort keeps append order for equal times.
    return all
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) =>
        a.entry.occurredAt === b.entry.occurredAt
          ? a.index - b.index
          : a.entry.occurredAt < b.entry.occurredAt
            ? -1
            : 1,
      )
      .map(({ entry }) => entry);
  }

  private async applyWalletCommand(
    id: Uuid,
    idempotencyKey: Uuid,
    command:
      | { type: 'wallet.adjustBalance'; payload: AdjustBalanceCommand['payload'] }
      | { type: 'wallet.correctOpening'; payload: CorrectOpeningCommand['payload'] },
  ): Promise<number> {
    await commitOnce(this.ledger, {
      ...command,
      idempotencyKey,
      actorId: this.ctx.ownerId,
      deviceId: this.ctx.deviceId,
      issuedAt: this.ctx.now(),
    });
    return balanceFromDayTotals(await this.dayTotals(), id);
  }

  update(id: Uuid, changes: WalletChanges, expectedVersion: number): Promise<Wallet> {
    return this.write(id, expectedVersion, (w) =>
      withDetails(
        {
          ...w,
          ...(changes.name === undefined ? {} : { name: changes.name.trim() }),
          ...(changes.type === undefined ? {} : { type: changes.type }),
          ...(changes.icon === undefined ? {} : { icon: changes.icon }),
          ...(changes.includeInAvailableCash === undefined
            ? {}
            : { includeInAvailableCash: changes.includeInAvailableCash }),
          ...(changes.isRestricted === undefined ? {} : { isRestricted: changes.isRestricted }),
        },
        changes,
      ),
    );
  }

  /** Archived wallets stay in history and totals but take no new postings (S06). */
  archive(id: Uuid, expectedVersion: number): Promise<Wallet> {
    return this.write(id, expectedVersion, (w) => ({ ...w, archivedAt: this.ctx.now() }));
  }

  unarchive(id: Uuid, expectedVersion: number): Promise<Wallet> {
    return this.write(id, expectedVersion, (w) => ({ ...w, archivedAt: null }));
  }

  /** Sets the list order. `ids` must name every visible or archived wallet once. */
  async reorder(ids: readonly Uuid[]): Promise<void> {
    await this.store.transaction(async (tx) => {
      const wallets = (await readAll(tx, 'wallets', this.ctx.ownerId)).filter(
        (w) => w.deletedAt === null,
      );
      const known = new Set(wallets.map((w) => w.id));
      if (
        ids.length !== known.size ||
        new Set(ids).size !== ids.length ||
        !ids.every((i) => known.has(i))
      ) {
        throw new StoreError('VALIDATION_ERROR', 'reorder must list every wallet exactly once');
      }
      for (const wallet of wallets) {
        const sortOrder = ids.indexOf(wallet.id);
        if (sortOrder !== wallet.sortOrder) {
          await tx.put('wallets', this.touched({ ...wallet, sortOrder }), wallet.version);
        }
      }
    });
  }

  /**
   * Tombstones a wallet that has no transactions, transfers or movements. Its OPENING and ADJUSTMENT
   * entries stay (they are immutable) but the wallet leaves every list and total.
   */
  async delete(id: Uuid, expectedVersion: number): Promise<void> {
    await this.store.transaction(async (tx) => {
      const wallet = await this.existing(tx, id);
      if (await this.usedIn(tx, id)) {
        throw new StoreError(
          'VALIDATION_ERROR',
          'this wallet has financial history; archive it instead',
        );
      }
      await tx.put(
        'wallets',
        this.touched({ ...wallet, deletedAt: this.ctx.now() }),
        expectedVersion,
      );
      await bumpLedgerRevision(tx);
    });
  }

  /** Deleted wallets, newest deletion first, for a restore screen (EP-009). */
  async listDeleted(): Promise<Wallet[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'wallets', this.ctx.ownerId));
    return all
      .filter((w) => w.deletedAt !== null)
      .sort((a, b) => ((a.deletedAt ?? '') < (b.deletedAt ?? '') ? 1 : -1));
  }

  /**
   * Undoes a delete (product owner, 2026-11-03): the wallet is visible again at the end
   * of the list, its balance counts in totals again, and it accepts postings unless it
   * was archived before being deleted.
   */
  restore(id: Uuid, expectedVersion: number): Promise<Wallet> {
    return this.store.transaction(async (tx) => {
      const wallet = await tx.get('wallets', id);
      if (!wallet) throw new StoreError('NOT_FOUND', `wallet ${id} not found`);
      if (wallet.deletedAt === null) {
        throw new StoreError('VALIDATION_ERROR', 'this wallet is not deleted');
      }
      const visible = (await readAll(tx, 'wallets', this.ctx.ownerId)).filter(
        (w) => w.deletedAt === null,
      );
      const restored = this.touched({
        ...wallet,
        deletedAt: null,
        sortOrder: visible.reduce((max, w) => Math.max(max, w.sortOrder + 1), 0),
      });
      await tx.put('wallets', restored, expectedVersion);
      await bumpLedgerRevision(tx);
      return restored;
    });
  }

  /**
   * True when the wallet has financial history, so it can only be archived, not deleted: records
   * that use it now (voided ones included), or ledger entries left by a record since moved away
   * (EP-077). Its own OPENING and ADJUSTMENT entries do not count (EP-007). An entry type from a
   * newer version does. Lets S07 offer the right action.
   */
  inUse(id: Uuid): Promise<boolean> {
    return this.store.transaction((tx) => this.usedIn(tx, id));
  }

  private async usedIn(tx: StoreTx, id: Uuid): Promise<boolean> {
    // Every record posts its entries in the same commit, so the ledger alone answers (EP-077).
    return this.hasHistoryEntry(tx, id);
  }

  private async hasHistoryEntry(tx: StoreTx, walletId: Uuid): Promise<boolean> {
    let after: string | null = null;
    do {
      const page: Page<LedgerEntry> = await tx.listEntries({
        ownerId: this.ctx.ownerId,
        walletId,
        after,
        limit: 1000,
      });
      if (page.items.some((e) => e.entryType !== 'OPENING' && e.entryType !== 'ADJUSTMENT')) {
        return true;
      }
      after = page.next;
    } while (after !== null);
    return false;
  }

  private async existing(tx: StoreTx, id: Uuid): Promise<Wallet> {
    const wallet = await tx.get('wallets', id);
    if (!wallet || wallet.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `wallet ${id} not found`);
    }
    return wallet;
  }

  private touched(wallet: Wallet): Wallet {
    return {
      ...wallet,
      version: wallet.version + 1,
      updatedAt: this.ctx.now(),
      deviceId: this.ctx.deviceId,
      schemaVersion: RECORD_SCHEMA_VERSION,
    };
  }

  /** Versioned update of one wallet; the ledger reloads, since archiving changes postings. */
  private write(id: Uuid, expectedVersion: number, change: (w: Wallet) => Wallet): Promise<Wallet> {
    return this.store.transaction(async (tx) => {
      const changed = this.touched(change(await this.existing(tx, id)));
      // ADR-032: a credit wallet's terms belong to credit wallets only, and its cards to its type.
      if (changed.type !== 'credit' && CREDIT_TERMS.some((f) => changed[f] !== undefined)) {
        throw new StoreError('VALIDATION_ERROR', 'credit terms are for credit wallets');
      }
      const cards = (await readAll(tx, 'payment_cards', this.ctx.ownerId)).filter(
        (c) => c.walletId === id && c.deletedAt === null,
      );
      if (cards.some((c) => c.kind !== cardKindFor(changed.type))) {
        throw new StoreError('VALIDATION_ERROR', 'the wallet holds cards of another kind');
      }
      await tx.put('wallets', changed, expectedVersion);
      await bumpLedgerRevision(tx);
      return changed;
    });
  }
}
