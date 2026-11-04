import type {
  LedgerCommand,
  Transaction,
  TransactionInput,
  Transfer,
  TransferInput,
  Uuid,
} from '@expense-planner/contracts';
import type { LedgerSuccess } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore, type OccurredRange, type Page } from '../store.ts';
import type { RepositoryContext } from './context.ts';

export interface TransferWithFee {
  transfer: Transfer;
  /** The posted fee expense of the transfer (ADR-003), if any. */
  fee: Transaction | null;
}

/**
 * Transactions and transfers (S04, S05). Every write is a ledger command: record, revise
 * (reversal and replacement in one commit) or void (ADR-002). Each call takes the
 * idempotency key of the user's action, so a retry posts nothing more (EP-009, EP-010).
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
      const fee =
        (await readAll(tx, 'transactions', this.ctx.ownerId)).find(
          (t) => t.transferId === id && t.status === 'posted',
        ) ?? null;
      return { transfer, fee };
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

  private async commit(
    command: Pick<LedgerCommand, 'type' | 'payload'>,
    idempotencyKey: Uuid,
    expectedVersion?: number,
  ): Promise<LedgerSuccess> {
    const { outcome } = await commitOnce(this.store, this.ledger, {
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
