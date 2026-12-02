import {
  TAG_SCHEMA_VERSION,
  TagNameSchema,
  isKnownLinkRelationship,
  type Tag,
  type Uuid,
} from '@expense-planner/contracts';
import { cleanTagName, normalizeTagName, tagId } from '@expense-planner/domain';
import { StoreError, readAll, type StoreTx, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** A rename onto a name another tag already has (ADR-045); merging tags is a later item. */
export class TagNameInUseError extends StoreError {
  constructor(readonly existingId: Uuid) {
    super('VALIDATION_ERROR', `another tag (${existingId}) already has that name`);
    this.name = 'TagNameInUseError';
  }
}

/** Tries before giving up on a free derived id; reached only by a long chain of renames. */
const MAX_ID_ATTEMPTS = 50;

/**
 * Tags (ADR-045, EP-039). Nothing here touches the ledger or a transaction. A tag's id comes from
 * its normalized name, so creating it again, or on another device, gives the same record.
 */
export class TagRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** A tag that is not deleted, or null. */
  get(id: Uuid): Promise<Tag | null> {
    return this.store.transaction(async (tx) => {
      const tag = await tx.get('tags', id);
      return tag && tag.ownerId === this.ctx.ownerId && tag.deletedAt === null ? tag : null;
    });
  }

  /** Every tag not deleted, by name then id. */
  async list(): Promise<Tag[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'tags', this.ctx.ownerId));
    return all
      .filter((t) => t.deletedAt === null)
      .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  }

  /**
   * The tag with this name, made if there is none (D4). A name already in use, in any case or
   * spacing, gives the existing tag; a deleted tag with the same id comes back under this name.
   */
  create(name: string): Promise<Tag> {
    const clean = this.validName(name);
    return this.store.transaction(async (tx) => {
      const same = await this.liveWithName(tx, clean);
      if (same) return same;
      const now = this.ctx.now();
      // The derived id is taken only when a tag that once had this name was renamed since; the
      // next derived id is tried, so devices in the same state still agree.
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
        const id = tagId(this.ctx.ownerId, attempt === 0 ? clean : `${clean}\u0000${attempt}`);
        const existing = await tx.get('tags', id);
        if (existing && existing.deletedAt === null) continue;
        const tag: Tag = existing
          ? {
              ...existing,
              name: clean,
              deletedAt: null,
              updatedAt: now,
              version: existing.version + 1,
              deviceId: this.ctx.deviceId,
            }
          : {
              id,
              ownerId: this.ctx.ownerId,
              createdAt: now,
              updatedAt: now,
              schemaVersion: TAG_SCHEMA_VERSION,
              version: 0,
              deletedAt: null,
              deviceId: this.ctx.deviceId,
              name: clean,
            };
        await tx.put('tags', tag, existing ? existing.version : null);
        return tag;
      }
      throw new StoreError('INTERNAL_ERROR', 'no free tag id');
    });
  }

  /** Renames a tag and keeps its id; refused onto a name another tag has (ADR-045). */
  rename(id: Uuid, name: string, expectedVersion: number): Promise<Tag> {
    const clean = this.validName(name);
    return this.store.transaction(async (tx) => {
      const tag = await this.liveTag(tx, id, expectedVersion);
      if (tag.name === clean) return tag;
      const same = await this.liveWithName(tx, clean);
      if (same && same.id !== id) throw new TagNameInUseError(same.id);
      const next: Tag = this.touched(tag, { name: clean });
      await tx.put('tags', next, tag.version);
      return next;
    });
  }

  /** Tombstones the tag and its links in one write; no transaction changes (ADR-045). */
  delete(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const tag = await this.liveTag(tx, id, expectedVersion);
      await tombstoneLinks(tx, this.ctx, { targetId: id }, (l) => l.targetType === 'tag');
      await tx.put('tags', this.touched(tag, { deletedAt: this.ctx.now() }), tag.version);
    });
  }

  private validName(name: string): string {
    const clean = cleanTagName(name);
    if (!TagNameSchema.safeParse(clean).success) {
      throw new StoreError('VALIDATION_ERROR', 'a tag name has 1 to 40 characters');
    }
    return clean;
  }

  private async liveWithName(tx: StoreTx, name: string): Promise<Tag | null> {
    const key = normalizeTagName(name);
    const all = await readAll(tx, 'tags', this.ctx.ownerId);
    return all.find((t) => t.deletedAt === null && normalizeTagName(t.name) === key) ?? null;
  }

  private async liveTag(tx: StoreTx, id: Uuid, expectedVersion: number): Promise<Tag> {
    const tag = await tx.get('tags', id);
    if (!tag || tag.ownerId !== this.ctx.ownerId || tag.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `tag ${id} not found`);
    }
    if (tag.version !== expectedVersion) {
      throw new StoreError(
        'VERSION_CONFLICT',
        `tag ${id}: expected version ${expectedVersion}, found ${tag.version}`,
      );
    }
    return tag;
  }

  private touched(tag: Tag, changes: Partial<Tag>): Tag {
    return {
      ...tag,
      ...changes,
      version: tag.version + 1,
      updatedAt: this.ctx.now(),
      deviceId: this.ctx.deviceId,
    };
  }
}

/**
 * Tombstones the live links of a record that this app understands, inside the caller's write. A
 * link from a newer app stays as it is (ADR-018); screens treat its missing target as gone.
 */
export async function tombstoneLinks(
  tx: StoreTx,
  ctx: RepositoryContext,
  by: { sourceId: Uuid } | { targetId: Uuid },
  which: (link: { sourceType: string; linkType: string; targetType: string }) => boolean,
): Promise<number> {
  const links = await tx.listLinks({ ownerId: ctx.ownerId, by });
  const now = ctx.now();
  let count = 0;
  for (const link of links) {
    if (link.deletedAt !== null || !isKnownLinkRelationship(link) || !which(link)) continue;
    await tx.put(
      'record_links',
      {
        ...link,
        deletedAt: now,
        updatedAt: now,
        version: link.version + 1,
        deviceId: ctx.deviceId,
      },
      link.version,
    );
    count += 1;
  }
  return count;
}
