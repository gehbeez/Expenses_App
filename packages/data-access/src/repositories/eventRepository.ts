import {
  EVENT_SCHEMA_VERSION,
  type CurrencyCode,
  type Event,
  type LocalDate,
  type Uuid,
} from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';
import { tombstoneLinks } from './tagRepository.ts';

/** What the S29 form edits (ADR-045). */
export interface EventInput {
  name: string;
  startDate: LocalDate;
  endDate: LocalDate | null;
  note: string | null;
  budgetMinor: number | null;
  budgetCurrency: CurrencyCode | null;
}

/**
 * Events and trips (ADR-045, EP-039). Nothing here touches the ledger or a transaction: an
 * event's figures are views over the incomes and expenses linked to it.
 */
export class EventRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** An event that is not deleted, archived ones included, or null. */
  get(id: Uuid): Promise<Event | null> {
    return this.store.transaction(async (tx) => {
      const event = await tx.get('events', id);
      return event && event.ownerId === this.ctx.ownerId && event.deletedAt === null ? event : null;
    });
  }

  /** Every event not deleted, archived ones included, latest start first, then name and id. */
  async list(): Promise<Event[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'events', this.ctx.ownerId));
    return all
      .filter((e) => e.deletedAt === null)
      .sort(
        (a, b) =>
          b.startDate.localeCompare(a.startDate) ||
          a.name.localeCompare(b.name) ||
          (a.id < b.id ? -1 : 1),
      );
  }

  /** Creates an event; the id comes from the caller, so a retried save creates one. */
  create(id: Uuid, input: EventInput): Promise<Event> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('events', id);
      if (existing) return existing;
      const now = this.ctx.now();
      const event: Event = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: EVENT_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        ...input,
        archivedAt: null,
      };
      await tx.put('events', event, null);
      return event;
    });
  }

  /** Saves the form's fields. A save with no change writes nothing. */
  update(id: Uuid, input: EventInput, expectedVersion: number): Promise<Event> {
    return this.change(id, expectedVersion, (e) => ({ ...e, ...input }));
  }

  archive(id: Uuid, expectedVersion: number): Promise<Event> {
    return this.change(id, expectedVersion, (e) =>
      e.archivedAt === null ? { ...e, archivedAt: this.ctx.now() } : e,
    );
  }

  restore(id: Uuid, expectedVersion: number): Promise<Event> {
    return this.change(id, expectedVersion, (e) => ({ ...e, archivedAt: null }));
  }

  /**
   * Tombstones the event, the links to it and its participant links in one write; no transaction
   * changes (ADR-045).
   */
  delete(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const event = await this.liveEvent(tx, id, expectedVersion);
      await tombstoneLinks(tx, this.ctx, { targetId: id }, (l) => l.targetType === 'event');
      await tombstoneLinks(tx, this.ctx, { sourceId: id }, (l) => l.sourceType === 'event');
      const now = this.ctx.now();
      await tx.put(
        'events',
        {
          ...event,
          deletedAt: now,
          updatedAt: now,
          version: event.version + 1,
          deviceId: this.ctx.deviceId,
        },
        event.version,
      );
    });
  }

  private async liveEvent(tx: StoreTx, id: Uuid, expectedVersion: number): Promise<Event> {
    const event = await tx.get('events', id);
    if (!event || event.ownerId !== this.ctx.ownerId || event.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `event ${id} not found`);
    }
    if (event.version !== expectedVersion) {
      throw new StoreError(
        'VERSION_CONFLICT',
        `event ${id}: expected version ${expectedVersion}, found ${event.version}`,
      );
    }
    return event;
  }

  private change(
    id: Uuid,
    expectedVersion: number,
    apply: (event: Event) => Event,
  ): Promise<Event> {
    return this.store.transaction(async (tx) => {
      const existing = await this.liveEvent(tx, id, expectedVersion);
      const changed = apply(existing);
      if (JSON.stringify(changed) === JSON.stringify(existing)) return existing;
      const next: Event = {
        ...changed,
        version: existing.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
      };
      await tx.put('events', next, existing.version);
      return next;
    });
  }
}
