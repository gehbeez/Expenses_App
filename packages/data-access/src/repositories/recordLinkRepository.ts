import {
  RECORD_LINK_SCHEMA_VERSION,
  RecordLinkInputSchema,
  isKnownLinkRelationship,
  type RecordLink,
  type RecordLinkInput,
  type UtcTimestamp,
  type Uuid,
} from '@expense-planner/contracts';
import { recordLinkId } from '@expense-planner/domain';
import { StoreError, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/**
 * Links between records (ADR-020). Nothing here reads or changes the ledger, and the ledger
 * revision does not move. A link's id comes from what it connects, so linking again is safe: the
 * same link and share change nothing, and linking after an unlink clears the tombstone.
 */
export class RecordLinkRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Adds a link, or changes its share. Rejects a relationship the registry does not list. */
  link(input: RecordLinkInput, options: { at?: UtcTimestamp } = {}): Promise<RecordLink> {
    const parsed = RecordLinkInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new StoreError('VALIDATION_ERROR', `invalid link: ${parsed.error.issues[0]?.message}`);
    }
    if (!isKnownLinkRelationship(parsed.data)) {
      throw new StoreError(
        'VALIDATION_ERROR',
        `unknown relationship ${parsed.data.sourceType} ${parsed.data.linkType} ${parsed.data.targetType}`,
      );
    }
    const id = recordLinkId(this.ctx.ownerId, parsed.data);
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('record_links', id);
      if (
        existing?.deletedAt === null &&
        existing.shareBp === parsed.data.shareBp &&
        existing.shareMinor === parsed.data.shareMinor
      ) {
        return existing;
      }
      const now = this.ctx.now();
      const record: RecordLink = existing
        ? {
            ...existing,
            ...parsed.data,
            deletedAt: null,
            updatedAt: now,
            version: existing.version + 1,
            deviceId: this.ctx.deviceId,
          }
        : {
            ...parsed.data,
            id,
            ownerId: this.ctx.ownerId,
            // EP-039: a link saved with its record carries the record's creation time.
            createdAt: options.at ?? now,
            updatedAt: options.at ?? now,
            schemaVersion: RECORD_LINK_SCHEMA_VERSION,
            version: 0,
            deletedAt: null,
            deviceId: this.ctx.deviceId,
          };
      await tx.put('record_links', record, existing ? existing.version : null);
      return record;
    });
  }

  /**
   * Removes a link, leaving a tombstone. Removing it again changes nothing. A link this app cannot
   * understand stays read-only (ADR-018), with UPGRADE_REQUIRED.
   */
  unlink(id: Uuid): Promise<RecordLink> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('record_links', id);
      if (!existing || existing.ownerId !== this.ctx.ownerId) {
        throw new StoreError('NOT_FOUND', `link ${id} not found`);
      }
      if (!isKnownLinkRelationship(existing)) {
        throw new StoreError('UPGRADE_REQUIRED', `link ${id} was written by a newer app`);
      }
      if (existing.deletedAt !== null) return existing;
      const now = this.ctx.now();
      const record: RecordLink = {
        ...existing,
        deletedAt: now,
        updatedAt: now,
        version: existing.version + 1,
        deviceId: this.ctx.deviceId,
      };
      await tx.put('record_links', record, existing.version);
      return record;
    });
  }

  /** Links from a record, including any of a type this app does not know; tombstones on request. */
  listBySource(
    sourceId: Uuid,
    options: { includeDeleted?: boolean } = {},
  ): Promise<RecordLink[]> {
    return this.store.transaction((tx) =>
      tx.listLinks({
        ownerId: this.ctx.ownerId,
        by: { sourceId },
        includeDeleted: options.includeDeleted ?? false,
      }),
    );
  }

  /** Links to a record, including any of a type this app does not know. */
  listByTarget(targetId: Uuid): Promise<RecordLink[]> {
    return this.store.transaction((tx) =>
      tx.listLinks({ ownerId: this.ctx.ownerId, by: { targetId } }),
    );
  }
}
