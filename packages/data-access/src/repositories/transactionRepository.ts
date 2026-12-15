import type {
  GroupAnnotation,
  GroupInput,
  LedgerCommand,
  RecordRevision,
  Transaction,
  TransactionAnnotation,
  TransactionGroup,
  TransactionInput,
  Transfer,
  TransferAnnotation,
  TransferInput,
  Uuid,
} from '@expense-planner/contracts';
import { categoryLines, isCategoryArchived, type LedgerSuccess } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore, type OccurredRange, type Page } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** EP-017: a purchase paid from several wallets with its payments, voided ones included. */
export interface PurchaseGroup {
  group: TransactionGroup;
  payments: Transaction[];
}

export interface TransferWithFee {
  transfer: Transfer;
  /** The posted fee expense of the transfer (ADR-003), if any. */
  fee: Transaction | null;
}

/**
 * Transactions and transfers (S04, S05). Every write is a ledger command: record, revise
 * (reversal and replacement in one commit), annotate (no ledger entries, ADR-020) or void
 * (ADR-002). Each call takes the idempotency key of the user's action, so a retry posts nothing
 * more (EP-009, EP-010).
 */
export class TransactionRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** A transaction by id, voided ones included (S05 shows them as voided). */
  get(id: Uuid): Promise<Transaction | null> {
    return this.store.transaction((tx) => tx.get('transactions', id));
  }

  async getTransfer(id: Uuid): Promise<TransferWithFee | null> {
    return this.store.transaction(async (tx) => {
      const transfer = await tx.get('transfers', id);
      if (!transfer) return null;
      // A fee shares its transfer's date (ADR-003), so the date index finds it.
      let after: string | null = null;
      do {
        const page: Page<Transaction> = await tx.listByOccurred('transactions', {
          ownerId: this.ctx.ownerId,
          fromAt: transfer.occurredAt,
          toAt: transfer.occurredAt,
          after,
          limit: 50,
        });
        const fee = page.items.find((t) => t.transferId === id && t.status === 'posted');
        if (fee) return { transfer, fee };
        after = page.next;
      } while (after !== null);
      return { transfer, fee: null };
    });
  }

  /** Transactions newest first, voided included, paged by cursor (S03, EP-011). */
  listByOccurred(range: OccurredRange = {}): Promise<Page<Transaction>> {
    return this.store.transaction((tx) =>
      tx.listByOccurred('transactions', { ...range, ownerId: this.ctx.ownerId }),
    );
  }

  /** Transfers newest first, voided included, paged by cursor (S03, EP-011). */
  listTransfersByOccurred(range: OccurredRange = {}): Promise<Page<Transfer>> {
    return this.store.transaction((tx) =>
      tx.listByOccurred('transfers', { ...range, ownerId: this.ctx.ownerId }),
    );
  }

  /** Records a transaction; a retry with the same key returns the one first recorded. */
  async record(input: TransactionInput, idempotencyKey: Uuid): Promise<Transaction> {
    const outcome = await this.commit(
      { type: 'transaction.record', payload: input },
      idempotencyKey,
    );
    return this.required(outcome.transactions[0]?.id ?? input.transactionId);
  }

  async revise(
    input: TransactionInput,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Transaction> {
    await this.commit(
      { type: 'transaction.revise', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(input.transactionId);
  }

  /** Changes category, note or priority. Posts nothing; no change does nothing (ADR-020). */
  async annotate(
    input: TransactionAnnotation,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Transaction> {
    await this.checkNewCategory(input);
    await this.commit(
      { type: 'transaction.annotate', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(input.transactionId);
  }

  async void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Transaction> {
    await this.commit(
      { type: 'transaction.void', payload: { transactionId: id } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(id);
  }

  /** Records a transfer; a retry with the same key returns the one first recorded. */
  async recordTransfer(input: TransferInput, idempotencyKey: Uuid): Promise<TransferWithFee> {
    const outcome = await this.commit({ type: 'transfer.record', payload: input }, idempotencyKey);
    return this.requiredTransfer(outcome.transfers[0]?.id ?? input.transferId);
  }

  async reviseTransfer(
    input: TransferInput,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<TransferWithFee> {
    await this.commit({ type: 'transfer.revise', payload: input }, idempotencyKey, expectedVersion);
    return this.requiredTransfer(input.transferId);
  }

  /** Changes a transfer's note. Posts nothing; no change does nothing (ADR-020). */
  async annotateTransfer(
    input: TransferAnnotation,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<TransferWithFee> {
    await this.commit(
      { type: 'transfer.annotate', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.requiredTransfer(input.transferId);
  }

  /** EP-017: a purchase and its payments, in id order; null when there is none. */
  getGroup(id: Uuid): Promise<PurchaseGroup | null> {
    return this.store.transaction(async (tx) => {
      const group = await tx.get('transaction_groups', id);
      if (!group || group.ownerId !== this.ctx.ownerId) return null;
      const payments = await tx.listGroupPayments({ ownerId: this.ctx.ownerId, subjectId: id });
      return { group, payments };
    });
  }

  /**
   * EP-017 (ADR-022, D8): records a purchase paid from several wallets, its group and one expense
   * per wallet, in one commit; a retry with the same key returns what was first recorded.
   */
  async recordGroup(input: GroupInput, idempotencyKey: Uuid): Promise<PurchaseGroup> {
    await this.checkGroupCategories(input, null);
    await this.commit({ type: 'group.record', payload: input }, idempotencyKey);
    return this.requiredGroup(input.groupId);
  }

  /** EP-017: sets every live payment's categories from the purchase's (ADR-052); posts nothing. */
  async annotateGroup(input: GroupAnnotation, idempotencyKey: Uuid): Promise<PurchaseGroup> {
    await this.checkGroupCategories(input, input.groupId);
    await this.commit({ type: 'group.annotate', payload: input }, idempotencyKey);
    return this.requiredGroup(input.groupId);
  }

  /** EP-017 (D9): "Delete whole purchase" voids every live payment, or nothing. */
  async voidGroup(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<PurchaseGroup> {
    // The live payments as this device has them: a change on another device since is a
    // conflict on the server (ADR-007).
    const found = await this.requiredGroup(id);
    const payments = found.payments
      .filter((t) => t.status === 'posted')
      .map((t) => ({ transactionId: t.id, expectedVersion: t.version }));
    await this.commit(
      { type: 'group.void', payload: { groupId: id, payments } },
      idempotencyKey,
      expectedVersion,
    );
    return this.requiredGroup(id);
  }

  /** A record's category and metadata changes, oldest first (OD-40). */
  revisions(recordId: Uuid): Promise<RecordRevision[]> {
    return this.store.transaction((tx) =>
      tx.listRevisions({ ownerId: this.ctx.ownerId, recordId }),
    );
  }

  async voidTransfer(
    id: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<TransferWithFee> {
    await this.commit(
      { type: 'transfer.void', payload: { transferId: id } },
      idempotencyKey,
      expectedVersion,
    );
    return this.requiredTransfer(id);
  }

  /**
   * A new category must exist, be active and match the kind; for a split, each line's (EP-048). A
   * category the record already has is not checked again, so a note can still change on a record
   * whose category was archived.
   */
  private async checkNewCategory(input: TransactionAnnotation): Promise<void> {
    await this.store.transaction(async (tx) => {
      const existing = await tx.get('transactions', input.transactionId);
      if (!existing) return;
      const had = new Set(categoryLines(existing).map((l) => l.categoryId));
      const wanted =
        input.allocations?.map((l) => l.categoryId) ??
        (input.categoryId === null ? [] : [input.categoryId]);
      // A categorised record cannot lose its category, as before splits.
      if (wanted.length === 0 && had.size > 0) {
        throw new StoreError('VALIDATION_ERROR', 'a category is required');
      }
      const added = wanted.filter((id) => !had.has(id));
      if (added.length === 0) return;
      const categories = await readAll(tx, 'categories', this.ctx.ownerId);
      const byId = new Map(categories.map((c) => [c.id, c]));
      for (const id of added) {
        const category = byId.get(id);
        if (!category || category.kind !== existing.kind || isCategoryArchived(category.id, byId)) {
          throw new StoreError('VALIDATION_ERROR', `category ${id} not usable`);
        }
      }
    });
  }

  /**
   * A purchase's categories exist, are active and are expense categories; on an edit, those its
   * payments already have are not checked again, as for one transaction.
   */
  private async checkGroupCategories(
    input: Pick<GroupInput, 'categoryId' | 'allocations'>,
    groupId: Uuid | null,
  ): Promise<void> {
    await this.store.transaction(async (tx) => {
      const had = new Set<Uuid>();
      if (groupId !== null) {
        const payments = await tx.listGroupPayments({
          ownerId: this.ctx.ownerId,
          subjectId: groupId,
        });
        for (const p of payments) for (const l of categoryLines(p)) had.add(l.categoryId);
      }
      const wanted =
        input.allocations?.map((l) => l.categoryId) ??
        (input.categoryId === null ? [] : [input.categoryId]);
      if (wanted.length === 0) throw new StoreError('VALIDATION_ERROR', 'a category is required');
      const added = wanted.filter((id) => !had.has(id));
      if (added.length === 0) return;
      const categories = await readAll(tx, 'categories', this.ctx.ownerId);
      const byId = new Map(categories.map((c) => [c.id, c]));
      for (const id of added) {
        const category = byId.get(id);
        if (!category || category.kind !== 'expense' || isCategoryArchived(category.id, byId)) {
          throw new StoreError('VALIDATION_ERROR', `category ${id} not usable`);
        }
      }
    });
  }

  private async requiredGroup(id: Uuid): Promise<PurchaseGroup> {
    const found = await this.getGroup(id);
    if (!found) throw new StoreError('NOT_FOUND', `group ${id} not found`);
    return found;
  }

  private async commit(
    command: Pick<LedgerCommand, 'type' | 'payload'>,
    idempotencyKey: Uuid,
    expectedVersion?: number,
  ): Promise<LedgerSuccess> {
    const { outcome } = await commitOnce(this.ledger, {
      ...command,
      idempotencyKey,
      actorId: this.ctx.ownerId,
      deviceId: this.ctx.deviceId,
      issuedAt: this.ctx.now(),
      ...(expectedVersion === undefined ? {} : { expectedVersion }),
    } as LedgerCommand);
    return outcome;
  }

  private async required(id: Uuid): Promise<Transaction> {
    const found = await this.get(id);
    if (!found) throw new StoreError('NOT_FOUND', `transaction ${id} not found`);
    return found;
  }

  private async requiredTransfer(id: Uuid): Promise<TransferWithFee> {
    const found = await this.getTransfer(id);
    if (!found) throw new StoreError('NOT_FOUND', `transfer ${id} not found`);
    return found;
  }
}
