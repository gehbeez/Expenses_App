import {
  MEMBER_BUDGET_SCHEMA_VERSION,
  type MemberBudget,
  type Uuid,
} from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** What the member budget form edits. The person is fixed once saved. */
export type MemberBudgetInput = Pick<
  MemberBudget,
  'personId' | 'name' | 'currency' | 'limitMinor' | 'categoryIds' | 'period'
>;

/**
 * Member budgets (EP-040, ADR-028, Batch 11 D6): a monthly plan over one person's share of
 * expenses. Kept apart from category budgets, so "total budgeted" never counts them. Nothing here
 * touches the ledger. Archived, never deleted.
 */
export class MemberBudgetRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Live member budgets, archived ones only when asked for, in creation order. */
  async list(options: { includeArchived?: boolean } = {}): Promise<MemberBudget[]> {
    const all = await this.store.transaction((tx) =>
      readAll(tx, 'member_budgets', this.ctx.ownerId),
    );
    return all
      .filter((b) => b.deletedAt === null)
      .filter((b) => options.includeArchived === true || b.archivedAt === null)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  }

  async get(id: Uuid): Promise<MemberBudget | null> {
    const found = await this.store.transaction((tx) => tx.get('member_budgets', id));
    return found && found.ownerId === this.ctx.ownerId && found.deletedAt === null ? found : null;
  }

  /** Creates a member budget; the id comes from the caller, so a retried save creates one. */
  create(id: Uuid, input: MemberBudgetInput): Promise<MemberBudget> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('member_budgets', id);
      if (existing) return existing;
      const person = await tx.get('people', input.personId);
      if (!person || person.ownerId !== this.ctx.ownerId || person.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `person ${input.personId} not found`);
      }
      const now = this.ctx.now();
      const budget: MemberBudget = {
        ...input,
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: MEMBER_BUDGET_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        name: input.name.trim(),
        categoryIds: [...new Set(input.categoryIds)],
        archivedAt: null,
      };
      await tx.put('member_budgets', budget, null);
      return budget;
    });
  }

  update(
    id: Uuid,
    input: Omit<MemberBudgetInput, 'personId'>,
    expectedVersion: number,
  ): Promise<MemberBudget> {
    return this.write(id, expectedVersion, (b) => ({
      ...b,
      ...input,
      name: input.name.trim(),
      categoryIds: [...new Set(input.categoryIds)],
    }));
  }

  archive(id: Uuid, expectedVersion: number): Promise<MemberBudget> {
    return this.write(id, expectedVersion, (b) =>
      b.archivedAt === null ? { ...b, archivedAt: this.ctx.now() } : b,
    );
  }

  unarchive(id: Uuid, expectedVersion: number): Promise<MemberBudget> {
    return this.write(id, expectedVersion, (b) => ({ ...b, archivedAt: null }));
  }

  private write(
    id: Uuid,
    expectedVersion: number,
    change: (b: MemberBudget) => MemberBudget,
  ): Promise<MemberBudget> {
    return this.store.transaction(async (tx) => {
      const found = await tx.get('member_budgets', id);
      if (!found || found.ownerId !== this.ctx.ownerId || found.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `member budget ${id} not found`);
      }
      if (found.version !== expectedVersion) {
        throw new StoreError(
          'VERSION_CONFLICT',
          `member budget ${id}: expected version ${expectedVersion}, found ${found.version}`,
        );
      }
      const next = change(found);
      if (JSON.stringify(next) === JSON.stringify(found)) return found;
      const touched: MemberBudget = {
        ...next,
        version: found.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
      };
      await tx.put('member_budgets', touched, found.version);
      return touched;
    });
  }
}
