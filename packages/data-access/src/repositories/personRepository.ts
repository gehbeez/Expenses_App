import {
  PERSON_SCHEMA_VERSION,
  type Person,
  type PersonGroupKey,
  type Uuid,
} from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** What the S14 form edits. */
export interface PersonInput {
  name: string;
  phone: string | null;
  note: string | null;
  groupKey: PersonGroupKey | null;
  customGroup: string | null;
}

/**
 * People (ADR-028, EP-016): one record per person for every module. Nothing here touches the
 * ledger. A person is archived, never deleted, so every record that names them keeps its name.
 */
export class PersonRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Person | null> {
    return this.store.transaction(async (tx) => {
      const person = await tx.get('people', id);
      return person && person.ownerId === this.ctx.ownerId ? person : null;
    });
  }

  /** Every person, archived ones included, by name then id. */
  async list(): Promise<Person[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'people', this.ctx.ownerId));
    return all
      .filter((p) => p.deletedAt === null)
      .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  }

  /** Creates a person; the id comes from the caller, so a retried save creates one. */
  create(id: Uuid, input: PersonInput): Promise<Person> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('people', id);
      if (existing) return existing;
      const now = this.ctx.now();
      const person: Person = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: PERSON_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        ...input,
        archivedAt: null,
      };
      await tx.put('people', person, null);
      return person;
    });
  }

  /** Saves the form's fields. A save with no change writes nothing. */
  update(id: Uuid, input: PersonInput, expectedVersion: number): Promise<Person> {
    return this.change(id, expectedVersion, (p) => ({ ...p, ...input }));
  }

  archive(id: Uuid, expectedVersion: number): Promise<Person> {
    return this.change(id, expectedVersion, (p) =>
      p.archivedAt === null ? { ...p, archivedAt: this.ctx.now() } : p,
    );
  }

  restore(id: Uuid, expectedVersion: number): Promise<Person> {
    return this.change(id, expectedVersion, (p) => ({ ...p, archivedAt: null }));
  }

  /**
   * Marks one person as the user (EP-040, Batch 11 D2), or nobody with null. At most one live person
   * carries the mark: it moves here in the same transaction. The field is left out, not set false,
   * on everyone else, so their records are unchanged unless they carried it.
   */
  markSelf(id: Uuid | null): Promise<void> {
    return this.store.transaction(async (tx) => {
      const all = (await readAll(tx, 'people', this.ctx.ownerId)).filter(
        (p) => p.deletedAt === null,
      );
      if (id !== null && !all.some((p) => p.id === id)) {
        throw new StoreError('NOT_FOUND', `person ${id} not found`);
      }
      for (const person of all) {
        const wanted = person.id === id;
        if ((person.isSelf === true) === wanted) continue;
        const rest: Person = { ...person };
        delete rest.isSelf;
        const next: Person = {
          ...rest,
          ...(wanted ? { isSelf: true } : {}),
          version: person.version + 1,
          updatedAt: this.ctx.now(),
          deviceId: this.ctx.deviceId,
        };
        await tx.put('people', next, person.version);
      }
    });
  }

  private change(
    id: Uuid,
    expectedVersion: number,
    apply: (person: Person) => Person,
  ): Promise<Person> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('people', id);
      if (!existing || existing.ownerId !== this.ctx.ownerId || existing.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `person ${id} not found`);
      }
      if (existing.version !== expectedVersion) {
        throw new StoreError(
          'VERSION_CONFLICT',
          `person ${id}: expected version ${expectedVersion}, found ${existing.version}`,
        );
      }
      const changed = apply(existing);
      if (JSON.stringify(changed) === JSON.stringify(existing)) return existing;
      const next: Person = {
        ...changed,
        version: existing.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
      };
      await tx.put('people', next, existing.version);
      return next;
    });
  }
}
