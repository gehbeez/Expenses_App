import type {
  LedgerCommand,
  Refund,
  IncomeReturnInput,
  RefundInput,
  RefundAnnotation,
  RefundLink,
  Uuid,
} from '@expense-planner/contracts';
import { isCategoryArchived, type LedgerSuccess } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore, type OccurredRange, type Page } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/**
 * Refunds (ADR-025, EP-063). Every write is a ledger command with the idempotency key of the
 * user's action, so a retry posts nothing more.
 */
export class RefundRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** A refund by id, voided ones included. */
  get(id: Uuid): Promise<Refund | null> {
    return this.store.transaction((tx) => tx.get('refunds', id));
  }

  /** Every refund in id order, voided ones included. */
  list(): Promise<Refund[]> {
    return this.store.transaction((tx) => readAll(tx, 'refunds', this.ctx.ownerId));
  }

  listForOriginal(transactionId: Uuid): Promise<Refund[]> {
    return this.store.transaction((tx) =>
      tx.listRefundsFor({ ownerId: this.ctx.ownerId, originalTransactionId: transactionId }),
    );
  }

  /** Refunds newest first, voided included, paged by cursor. */
  listByOccurred(range: OccurredRange = {}): Promise<Page<Refund>> {
    return this.store.transaction((tx) =>
      tx.listByOccurred('refunds', { ...range, ownerId: this.ctx.ownerId }),
    );
  }

  /** ADR-048 and ADR-049: refunds that name a debt, voided ones included. */
  listAgainstDebt(debtId: Uuid): Promise<Refund[]> {
    return this.store.transaction((tx) =>
      tx.listRefundsFor({ ownerId: this.ctx.ownerId, againstDebtId: debtId }),
    );
  }

  listForWallet(walletId: Uuid): Promise<Refund[]> {
    return this.store.transaction((tx) =>
      tx.listRefundsFor({ ownerId: this.ctx.ownerId, walletId }),
    );
  }

  /** Records a refund; a retry with the same key returns the one first recorded. */
  async record(input: RefundInput, idempotencyKey: Uuid): Promise<Refund> {
    await this.checkCategory(input.categoryId);
    const outcome = await this.commit({ type: 'refund.record', payload: input }, idempotencyKey);
    return this.required(outcome.refunds?.[0]?.id ?? input.refundId);
  }

  async revise(input: RefundInput, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund> {
    await this.checkCategory(input.categoryId);
    await this.commit({ type: 'refund.revise', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.refundId);
  }

  async void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund> {
    await this.commit(
      { type: 'refund.void', payload: { refundId: id } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(id);
  }

  /** Changes the note, or an unlinked refund's category (ADR-039). Posts nothing. */
  async annotate(
    input: RefundAnnotation,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Refund> {
    await this.checkCategory(input.categoryId);
    await this.commit({ type: 'refund.annotate', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.refundId);
  }

  /** ADR-050 (EP-116): gives back part or all of an income transaction, as one command. */
  async returnIncome(input: IncomeReturnInput, idempotencyKey: Uuid): Promise<Refund> {
    const outcome = await this.commit({ type: 'income.return', payload: input }, idempotencyKey);
    return this.required(outcome.refunds?.[0]?.id ?? input.refundId);
  }

  /** Attaches an unlinked refund to an expense. Posts nothing. */
  async link(input: RefundLink, expectedVersion: number, idempotencyKey: Uuid): Promise<Refund> {
    await this.commit({ type: 'refund.link', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.refundId);
  }

  /** ADR-025: one atomic command that voids a transfer and its fee's refunds, all by reversals. */
  async voidTransferWithFeeRefunds(
    transferId: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<void> {
    await this.commit(
      { type: 'transfer.voidWithFeeRefunds', payload: { transferId } },
      idempotencyKey,
      expectedVersion,
    );
  }

  /** An unlinked refund's category must exist, be active and be an expense category. */
  private async checkCategory(categoryId: Uuid | null): Promise<void> {
    if (categoryId === null) return;
    await this.store.transaction(async (tx) => {
      const categories = await readAll(tx, 'categories', this.ctx.ownerId);
      const category = categories.find((c) => c.id === categoryId);
      if (
        !category ||
        category.kind !== 'expense' ||
        isCategoryArchived(category.id, new Map(categories.map((c) => [c.id, c])))
      ) {
        throw new StoreError('VALIDATION_ERROR', `category ${categoryId} not usable`);
      }
    });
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

  private async required(id: Uuid): Promise<Refund> {
    const found = await this.get(id);
    if (!found) throw new StoreError('NOT_FOUND', `refund ${id} not found`);
    return found;
  }
}
