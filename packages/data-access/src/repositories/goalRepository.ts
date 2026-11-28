import {
  GOAL_ENTRY_SCHEMA_VERSION,
  GOAL_SCHEMA_VERSION,
  type CurrencyCode,
  type Goal,
  type GoalEntry,
  type GoalSource,
  type LocalDate,
  type Uuid,
} from '@expense-planner/contracts';
import { canTakeBack } from '@expense-planner/domain';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** What the S28 form edits. Currency and source are fixed once the goal is saved (D2). */
export interface GoalInput {
  name: string;
  currency: CurrencyCode;
  targetMinor: number;
  targetDate: LocalDate | null;
  source: GoalSource;
  walletIds: Uuid[];
}

export interface GoalEntryInput {
  /** Positive sets aside, negative takes back (D5). */
  amountMinor: number;
  date: LocalDate;
  note: string | null;
}

/** A goal rule that refused a write, so the screen can say which (ADR-041). */
export type GoalRule =
  /** D4: another active goal already uses the wallet. */
  | 'walletInUse'
  /** D3: the wallet is in another currency. */
  | 'walletCurrency'
  /** The wallet does not exist or is deleted. */
  | 'walletMissing'
  /** D5: the set-aside total would go below zero. */
  | 'belowZero'
  /** D2: currency and source are fixed once saved. */
  | 'fixed'
  /** Entries are for goals set aside by hand, while active. */
  | 'notManual'
  | 'completed';

export class GoalRuleError extends StoreError {
  constructor(
    readonly rule: GoalRule,
    message: string,
  ) {
    super('VALIDATION_ERROR', message);
    this.name = 'GoalRuleError';
  }
}

const byDate = (a: GoalEntry, b: GoalEntry) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1;

/**
 * Savings goals and their set-aside entries (EP-095, ADR-041). Nothing here touches the ledger,
 * a wallet or any record that moves money: a goal only tracks.
 */
export class GoalRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Goal | null> {
    return this.store.transaction(async (tx) => {
      const goal = await tx.get('goals', id);
      return goal && goal.ownerId === this.ctx.ownerId && goal.deletedAt === null ? goal : null;
    });
  }

  /** Every goal not deleted, completed ones included, oldest first. */
  async list(): Promise<Goal[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'goals', this.ctx.ownerId));
    return all
      .filter((g) => g.deletedAt === null)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  }

  /** Live set-aside entries of every goal, by date. */
  async listEntries(): Promise<GoalEntry[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'goal_entries', this.ctx.ownerId));
    return all.filter((e) => e.deletedAt === null).sort(byDate);
  }

  /** Live set-aside entries of one goal, by date. */
  entriesOf(goalId: Uuid): Promise<GoalEntry[]> {
    return this.store.transaction((tx) => this.liveEntries(tx, goalId));
  }

  /** Creates a goal; the id comes from the caller, so a retried save creates one. */
  create(id: Uuid, input: GoalInput): Promise<Goal> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('goals', id);
      if (existing) return existing;
      await this.checkWallets(tx, id, input.currency, input.source, input.walletIds, true);
      const now = this.ctx.now();
      const goal: Goal = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: GOAL_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        ...input,
        completedAt: null,
      };
      await tx.put('goals', goal, null);
      return goal;
    });
  }

  /** Saves the form's fields. A save with no change writes nothing. */
  update(id: Uuid, input: GoalInput, expectedVersion: number): Promise<Goal> {
    return this.change(id, expectedVersion, async (tx, goal) => {
      if (input.currency !== goal.currency || input.source !== goal.source) {
        throw new GoalRuleError('fixed', 'a goal keeps its currency and source');
      }
      // Only wallets newly linked are checked: a linked wallet deleted since stays until unlinked.
      const added = input.walletIds.filter((w) => !goal.walletIds.includes(w));
      // D4 holds for active goals only; a completed goal frees its wallets.
      await this.checkWallets(tx, id, goal.currency, goal.source, added, goal.completedAt === null);
      return { ...goal, ...input };
    });
  }

  /** D7: moves a goal to Completed and frees its wallets. */
  complete(id: Uuid, expectedVersion: number): Promise<Goal> {
    return this.change(id, expectedVersion, (_tx, goal) =>
      goal.completedAt === null ? { ...goal, completedAt: this.ctx.now() } : goal,
    );
  }

  /** D7: back to active, as long as no other active goal took its wallets meanwhile. */
  reopen(id: Uuid, expectedVersion: number): Promise<Goal> {
    return this.change(id, expectedVersion, async (tx, goal) => {
      if (goal.completedAt === null) return goal;
      await this.checkInUse(tx, id, goal.walletIds);
      return { ...goal, completedAt: null };
    });
  }

  /** Tombstones the goal and its entries in one transaction. No balance changes (ADR-041). */
  delete(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const goal = await this.liveGoal(tx, id, expectedVersion);
      const now = this.ctx.now();
      for (const entry of await this.liveEntries(tx, id)) {
        await tx.put('goal_entries', this.touched(entry, { deletedAt: now }), entry.version);
      }
      await tx.put('goals', this.touched(goal, { deletedAt: now }), goal.version);
    });
  }

  /** Adds a set-aside entry (D5); the id comes from the caller, so a retried save adds one. */
  addEntry(id: Uuid, goalId: Uuid, input: GoalEntryInput): Promise<GoalEntry> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('goal_entries', id);
      if (existing) return existing;
      const goal = await tx.get('goals', goalId);
      if (!goal || goal.ownerId !== this.ctx.ownerId || goal.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `goal ${goalId} not found`);
      }
      if (goal.source !== 'manual') throw new GoalRuleError('notManual', 'goal follows wallets');
      if (goal.completedAt !== null) throw new GoalRuleError('completed', 'goal is completed');
      if (!canTakeBack(await this.liveEntries(tx, goalId), input.amountMinor)) {
        throw new GoalRuleError('belowZero', 'more than is set aside');
      }
      const now = this.ctx.now();
      const entry: GoalEntry = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: GOAL_ENTRY_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        goalId,
        ...input,
      };
      await tx.put('goal_entries', entry, null);
      return entry;
    });
  }

  /** Deletes an entry, unless that would leave the set-aside total below zero (D5). */
  deleteEntry(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const entry = await tx.get('goal_entries', id);
      if (!entry || entry.ownerId !== this.ctx.ownerId || entry.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `goal entry ${id} not found`);
      }
      if (entry.version !== expectedVersion) {
        throw new StoreError('VERSION_CONFLICT', `goal entry ${id}: version ${entry.version}`);
      }
      const goal = await tx.get('goals', entry.goalId);
      if (goal && goal.completedAt !== null) {
        throw new GoalRuleError('completed', 'goal is completed');
      }
      const rest = (await this.liveEntries(tx, entry.goalId)).filter((e) => e.id !== id);
      if (!canTakeBack(rest, 0)) throw new GoalRuleError('belowZero', 'total would be below 0');
      await tx.put(
        'goal_entries',
        this.touched(entry, { deletedAt: this.ctx.now() }),
        entry.version,
      );
    });
  }

  private async liveEntries(tx: StoreTx, goalId: Uuid): Promise<GoalEntry[]> {
    const all = await readAll(tx, 'goal_entries', this.ctx.ownerId);
    return all.filter((e) => e.goalId === goalId && e.deletedAt === null).sort(byDate);
  }

  private async liveGoal(tx: StoreTx, id: Uuid, expectedVersion: number): Promise<Goal> {
    const goal = await tx.get('goals', id);
    if (!goal || goal.ownerId !== this.ctx.ownerId || goal.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `goal ${id} not found`);
    }
    if (goal.version !== expectedVersion) {
      throw new StoreError(
        'VERSION_CONFLICT',
        `goal ${id}: expected version ${expectedVersion}, found ${goal.version}`,
      );
    }
    return goal;
  }

  /** D3 and D4 for wallets being linked to goal `id`. */
  private async checkWallets(
    tx: StoreTx,
    id: Uuid,
    currency: CurrencyCode,
    source: GoalSource,
    walletIds: readonly Uuid[],
    activeGoal: boolean,
  ): Promise<void> {
    if (source === 'manual') return;
    for (const walletId of walletIds) {
      const wallet = await tx.get('wallets', walletId);
      if (!wallet || wallet.ownerId !== this.ctx.ownerId || wallet.deletedAt !== null) {
        throw new GoalRuleError('walletMissing', `wallet ${walletId} not found`);
      }
      if (wallet.currency !== currency) {
        throw new GoalRuleError('walletCurrency', `wallet ${walletId} is not in ${currency}`);
      }
    }
    if (activeGoal) await this.checkInUse(tx, id, walletIds);
  }

  private async checkInUse(tx: StoreTx, id: Uuid, walletIds: readonly Uuid[]): Promise<void> {
    if (walletIds.length === 0) return;
    const others = (await readAll(tx, 'goals', this.ctx.ownerId)).filter(
      (g) => g.id !== id && g.deletedAt === null && g.completedAt === null,
    );
    for (const walletId of walletIds) {
      if (others.some((g) => g.walletIds.includes(walletId))) {
        throw new GoalRuleError('walletInUse', `wallet ${walletId} backs another active goal`);
      }
    }
  }

  private change(
    id: Uuid,
    expectedVersion: number,
    apply: (tx: StoreTx, goal: Goal) => Goal | Promise<Goal>,
  ): Promise<Goal> {
    return this.store.transaction(async (tx) => {
      const existing = await this.liveGoal(tx, id, expectedVersion);
      const changed = await apply(tx, existing);
      if (JSON.stringify(changed) === JSON.stringify(existing)) return existing;
      const next = this.touched(changed, {});
      await tx.put('goals', next, existing.version);
      return next;
    });
  }

  private touched<T extends Goal | GoalEntry>(record: T, changes: Partial<T>): T {
    return {
      ...record,
      ...changes,
      version: record.version + 1,
      updatedAt: this.ctx.now(),
      deviceId: this.ctx.deviceId,
    };
  }
}
