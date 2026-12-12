import { HOUSEHOLD_SCHEMA_VERSION, type Household, type Uuid } from '@expense-planner/contracts';
import { householdId } from '@expense-planner/domain';
import { StoreError, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/**
 * The profile's household record (EP-040, Batch 11 D2 and option A): which person is "This is me".
 * One per profile, its id derived from the profile's. The mark names a person of this profile and
 * never creates one. An archived person keeps the mark, as history keeps them (D11).
 */
export class HouseholdRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  async get(): Promise<Household | null> {
    const found = await this.store.transaction((tx) =>
      tx.get('household', householdId(this.ctx.ownerId)),
    );
    return found && found.ownerId === this.ctx.ownerId && found.deletedAt === null ? found : null;
  }

  /** The person marked "This is me", or null. */
  async selfPersonId(): Promise<Uuid | null> {
    return (await this.get())?.selfPersonId ?? null;
  }

  /** Marks one person as the user, or nobody with null. Setting the same value writes nothing. */
  setSelf(personId: Uuid | null): Promise<Household> {
    return this.store.transaction(async (tx) => {
      if (personId !== null) {
        const person = await tx.get('people', personId);
        if (!person || person.ownerId !== this.ctx.ownerId || person.deletedAt !== null) {
          throw new StoreError('NOT_FOUND', `person ${personId} not found`);
        }
      }
      const id = householdId(this.ctx.ownerId);
      const current = await tx.get('household', id);
      const now = this.ctx.now();
      if (!current) {
        const created: Household = {
          id,
          ownerId: this.ctx.ownerId,
          createdAt: now,
          updatedAt: now,
          schemaVersion: HOUSEHOLD_SCHEMA_VERSION,
          version: 0,
          deletedAt: null,
          deviceId: this.ctx.deviceId,
          selfPersonId: personId,
        };
        await tx.put('household', created, null);
        return created;
      }
      if (current.selfPersonId === personId && current.deletedAt === null) return current;
      const next: Household = {
        ...current,
        selfPersonId: personId,
        deletedAt: null,
        version: current.version + 1,
        updatedAt: now,
        deviceId: this.ctx.deviceId,
      };
      await tx.put('household', next, current.version);
      return next;
    });
  }
}
