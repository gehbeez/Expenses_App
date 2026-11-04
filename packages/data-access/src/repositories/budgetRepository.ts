import { BUDGET_SCHEMA_VERSION, type Budget, type Uuid } from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** Budget fields the user edits (S09). */
export type BudgetInput = Pick<
  Budget,
  'name' | 'currency' | 'limitMinor' | 'categoryIds' | 'period'
>;

/**
 * Budgets (S08/S09, EP-013). ADR-006: a category may be listed directly in only one active
 * budget; nesting through the hierarchy (ADR-017) is allowed and the screen warns. Budgets
 * never touch transactions or the ledger. Deleting is not offered: budgets are archived.
 */
export class BudgetRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Live budgets, archived ones only when asked for, in creation order. */
  list(options: { includeArchived?: boolean } = {}): Promise<Budget[]> {
    return this.store.transaction(async (tx) =>
      (await this.live(tx)).filter(
        (b) => options.includeArchived === true || b.archivedAt === null,
      ),
    );
  }

  async get(id: Uuid): Promise<Budget | null> {
    const found = await this.store.transaction((tx) => tx.get('budgets', id));
    return found && found.deletedAt === null ? found : null;
  }

  create(input: BudgetInput): Promise<Budget> {
    return this.store.transaction(async (tx) => {
      const now = this.ctx.now();
      const budget: Budget = {
        ...input,
        id: this.ctx.ids.newId(),
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: BUDGET_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        name: input.name.trim(),
        categoryIds: [...new Set(input.categoryIds)],
        archivedAt: null,
      };
      await this.checkUnique(tx, budget);
      await tx.put('budgets', budget, null);
      return budget;
    });
  }

  update(id: Uuid, input: BudgetInput, expectedVersion: number): Promise<Budget> {
    return this.write(id, expectedVersion, (b) => ({
      ...b,
      ...input,
      name: input.name.trim(),
      categoryIds: [...new Set(input.categoryIds)],
    }));
  }

  archive(id: Uuid, expectedVersion: number): Promise<Budget> {
    return this.write(id, expectedVersion, (b) => ({ ...b, archivedAt: this.ctx.now() }));
  }

  unarchive(id: Uuid, expectedVersion: number): Promise<Budget> {
    return this.write(id, expectedVersion, (b) => ({ ...b, archivedAt: null }));
  }

  private live(tx: StoreTx): Promise<Budget[]> {
    return readAll(tx, 'budgets', this.ctx.ownerId).then((all) =>
      all.filter((b) => b.deletedAt === null),
    );
  }

  /** ADR-006: one active budget per category (listed directly) and period. */
  private async checkUnique(tx: StoreTx, budget: Budget): Promise<void> {
    if (budget.archivedAt !== null) return;
    const taken = new Set(
      (await this.live(tx))
        .filter((b) => b.id !== budget.id && b.archivedAt === null && b.period === budget.period)
        .flatMap((b) => b.categoryIds),
    );
    if (budget.categoryIds.some((id) => taken.has(id))) {
      throw new StoreError('VALIDATION_ERROR', 'a category already has an active budget');
    }
  }

  private write(id: Uuid, expectedVersion: number, change: (b: Budget) => Budget): Promise<Budget> {
    return this.store.transaction(async (tx) => {
      const found = await tx.get('budgets', id);
      if (!found || found.deletedAt !== null)
        throw new StoreError('NOT_FOUND', `budget ${id} not found`);
      const next = change(found);
      await this.checkUnique(tx, next);
      const touched: Budget = {
        ...next,
        version: found.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
        schemaVersion: BUDGET_SCHEMA_VERSION,
      };
      await tx.put('budgets', touched, expectedVersion);
      return touched;
    });
  }
}
