import { receiptSchemaVersion, type Receipt, type Uuid } from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** What S18 edits on a receipt; its subject is fixed once saved (ADR-052). */
export type ReceiptInput = Pick<
  Receipt,
  | 'merchantName'
  | 'merchantId'
  | 'receiptDate'
  | 'invoiceNumber'
  | 'pricesIncludeTax'
  | 'status'
  | 'lines'
>;

/** The expense or purchase a receipt describes: exactly one (ADR-052). */
export type ReceiptSubject =
  { transactionId: Uuid; groupId: null } | { transactionId: null; groupId: Uuid };

/**
 * Receipts (EP-017, ADR-052). A receipt posts nothing and moves no money: confirming it sets its
 * payment's categories through a category edit, which the application does through the ledger.
 * One live receipt per expense or purchase.
 */
export class ReceiptRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Receipt | null> {
    return this.store.transaction(async (tx) => {
      const found = await tx.get('receipts', id);
      return found && found.ownerId === this.ctx.ownerId && found.deletedAt === null ? found : null;
    });
  }

  /** The live receipt of an expense or a purchase, or null. */
  forSubject(subjectId: Uuid): Promise<Receipt | null> {
    return this.store.transaction((tx) => this.liveFor(tx, subjectId));
  }

  /** Every live receipt, for duplicate warnings (ADR-052, D7). */
  async list(): Promise<Receipt[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'receipts', this.ctx.ownerId));
    return all.filter((r) => r.deletedAt === null);
  }

  /**
   * Creates a receipt for an expense or a purchase, in its currency. The id comes from the caller,
   * so a retried save creates one; the same id for another subject is refused.
   */
  create(id: Uuid, subject: ReceiptSubject, input: ReceiptInput): Promise<Receipt> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('receipts', id);
      if (existing) {
        if (
          existing.transactionId !== subject.transactionId ||
          existing.groupId !== subject.groupId
        ) {
          throw new StoreError('VALIDATION_ERROR', `receipt ${id} exists`);
        }
        return existing;
      }
      const subjectId = subject.transactionId ?? subject.groupId;
      if (await this.liveFor(tx, subjectId)) {
        throw new StoreError('VALIDATION_ERROR', 'receipt:exists');
      }
      const currency = await this.currencyOf(tx, subject);
      const now = this.ctx.now();
      const receipt: Receipt = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: receiptSchemaVersion(input.lines),
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        ...subject,
        currency,
        ...input,
      };
      await tx.put('receipts', receipt, null);
      return receipt;
    });
  }

  /** Replaces what the receipt says; an unchanged save writes nothing. */
  update(id: Uuid, input: ReceiptInput, expectedVersion: number): Promise<Receipt> {
    return this.store.transaction(async (tx) => {
      const current = await this.required(tx, id);
      // EP-045: an input without a merchant clears it; unknown fields stay (ADR-051).
      const kept: Receipt = { ...current };
      delete kept.merchantId;
      const next: Receipt = {
        ...kept,
        ...input,
        schemaVersion: receiptSchemaVersion(input.lines),
      };
      if (JSON.stringify(next) === JSON.stringify(current)) return current;
      const saved: Receipt = {
        ...next,
        version: current.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
      };
      await tx.put('receipts', saved, expectedVersion);
      return saved;
    });
  }

  /** Deletes the receipt only; the payment's categories stay as they are (ADR-052). */
  delete(id: Uuid, expectedVersion: number): Promise<Receipt> {
    return this.store.transaction(async (tx) => {
      const current = await this.required(tx, id);
      const now = this.ctx.now();
      const deleted: Receipt = {
        ...current,
        deletedAt: now,
        version: current.version + 1,
        updatedAt: now,
        deviceId: this.ctx.deviceId,
      };
      await tx.put('receipts', deleted, expectedVersion);
      return deleted;
    });
  }

  private async liveFor(tx: StoreTx, subjectId: Uuid): Promise<Receipt | null> {
    const found = await tx.listReceiptsFor({ ownerId: this.ctx.ownerId, subjectId });
    return found.find((r) => r.deletedAt === null) ?? null;
  }

  private async required(tx: StoreTx, id: Uuid): Promise<Receipt> {
    const found = await tx.get('receipts', id);
    if (!found || found.ownerId !== this.ctx.ownerId || found.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `receipt ${id} not found`);
    }
    return found;
  }

  /** A receipt describes an expense or a purchase of this profile, in its currency. */
  private async currencyOf(tx: StoreTx, subject: ReceiptSubject): Promise<Receipt['currency']> {
    if (subject.transactionId !== null) {
      const t = await tx.get('transactions', subject.transactionId);
      if (!t || t.ownerId !== this.ctx.ownerId || t.kind !== 'expense') {
        throw new StoreError('NOT_FOUND', `expense ${subject.transactionId} not found`);
      }
      return t.currency;
    }
    const g = await tx.get('transaction_groups', subject.groupId);
    if (!g || g.ownerId !== this.ctx.ownerId) {
      throw new StoreError('NOT_FOUND', `purchase ${subject.groupId} not found`);
    }
    return g.currency;
  }
}
