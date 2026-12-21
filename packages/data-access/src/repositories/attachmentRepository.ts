import {
  ASSET_ATTACHMENT_SCHEMA_VERSION,
  HOLDING_ATTACHMENT_SCHEMA_VERSION,
  ATTACHMENT_SCHEMA_VERSION,
  MAX_PHOTOS_PER_RECORD,
  type Attachment,
  type AttachmentSubjectKind,
  type Uuid,
} from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore, type StoreTx, type TableName } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** What a processed photo is, before it has a row (EP-094). */
export interface NewAttachmentInput {
  id: Uuid;
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
}

export interface AttachmentSubject {
  kind: AttachmentSubjectKind;
  id: Uuid;
}

const SUBJECT_TABLE: Record<AttachmentSubjectKind, TableName> = {
  transaction: 'transactions',
  transfer: 'transfers',
  refund: 'refunds',
  asset: 'assets',
  assetEvent: 'asset_events',
  holdingTrade: 'holding_trades',
};

const byPosition = (a: Attachment, b: Attachment) =>
  a.position - b.position || (a.id < b.id ? -1 : 1);

/**
 * Bill photo rows (EP-094, ADR-042). The bytes are kept by the platform's file store under each
 * row's id. Nothing here reads or changes the ledger or the photo's record, and the table is not
 * synced, so a photo never reaches the outbox.
 */
export class AttachmentRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /**
   * Adds photos at the end of a record's photos, in one transaction. The record must exist and not
   * be deleted (a voided one may take photos: it stays visible). At most five live photos.
   */
  add(subject: AttachmentSubject, photos: readonly NewAttachmentInput[]): Promise<Attachment[]> {
    return this.store.transaction(async (tx) => {
      const record = await tx.get(SUBJECT_TABLE[subject.kind], subject.id);
      if (!record || record.ownerId !== this.ctx.ownerId || record.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `${subject.kind} ${subject.id} not found`);
      }
      const live = await this.live(tx, subject.id);
      if (live.length + photos.length > MAX_PHOTOS_PER_RECORD) {
        throw new StoreError(
          'VALIDATION_ERROR',
          `at most ${MAX_PHOTOS_PER_RECORD} photos on one record`,
        );
      }
      let position = live.reduce((max, a) => Math.max(max, a.position + 1), 0);
      const now = this.ctx.now();
      const added: Attachment[] = [];
      for (const photo of photos) {
        const row: Attachment = {
          id: photo.id,
          ownerId: this.ctx.ownerId,
          createdAt: now,
          updatedAt: now,
          schemaVersion:
            subject.kind === 'holdingTrade'
              ? HOLDING_ATTACHMENT_SCHEMA_VERSION
              : subject.kind === 'asset' || subject.kind === 'assetEvent'
                ? ASSET_ATTACHMENT_SCHEMA_VERSION
                : ATTACHMENT_SCHEMA_VERSION,
          version: 0,
          deletedAt: null,
          deviceId: this.ctx.deviceId,
          subjectKind: subject.kind,
          subjectId: subject.id,
          mediaType: 'image/jpeg',
          byteSize: photo.byteSize,
          width: photo.width,
          height: photo.height,
          sha256: photo.sha256,
          position: position++,
        };
        await tx.put('attachments', row, null);
        added.push(row);
      }
      return added;
    });
  }

  /** Removes photos, leaving tombstones. Removing one again changes nothing. */
  remove(ids: readonly Uuid[]): Promise<Attachment[]> {
    return this.store.transaction(async (tx) => {
      const removed: Attachment[] = [];
      for (const id of ids) {
        const existing = await tx.get('attachments', id);
        if (!existing || existing.ownerId !== this.ctx.ownerId) {
          throw new StoreError('NOT_FOUND', `photo ${id} not found`);
        }
        if (existing.deletedAt !== null) continue;
        const now = this.ctx.now();
        const row: Attachment = {
          ...existing,
          deletedAt: now,
          updatedAt: now,
          version: existing.version + 1,
          deviceId: this.ctx.deviceId,
        };
        await tx.put('attachments', row, existing.version);
        removed.push(row);
      }
      return removed;
    });
  }

  /** A record's photos, in their order. */
  listFor(subjectId: Uuid): Promise<Attachment[]> {
    return this.store.transaction((tx) => this.live(tx, subjectId));
  }

  /** Every live photo of the profile, for counts on S03 and the start-up check. */
  async listAll(): Promise<Attachment[]> {
    const rows = await this.store.transaction((tx) => readAll(tx, 'attachments', this.ctx.ownerId));
    return rows.filter((a) => a.deletedAt === null).sort(byPosition);
  }

  private async live(tx: StoreTx, subjectId: Uuid): Promise<Attachment[]> {
    const rows = await tx.listAttachmentsFor({ ownerId: this.ctx.ownerId, subjectId });
    return rows.filter((a) => a.deletedAt === null).sort(byPosition);
  }
}
