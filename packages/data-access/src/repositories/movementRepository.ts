import type { LedgerCommand, Movement, MovementInput, Uuid } from '@expense-planner/contracts';
import type { LedgerSuccess } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/**
 * Capital movements (ADR-019, EP-035). Every write is a ledger command with the idempotency key
 * of the user's action, so a retry posts nothing more. Modules add screens later.
 */
export class MovementRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** A movement by id, voided ones included. */
  get(id: Uuid): Promise<Movement | null> {
    return this.store.transaction((tx) => tx.get('movements', id));
  }

  /** A wallet's movements in id order, voided ones included. */
  async listForWallet(walletId: Uuid): Promise<Movement[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'movements', this.ctx.ownerId));
    return all.filter((m) => m.walletId === walletId);
  }

  /** Records a movement; a retry with the same key returns the one first recorded. */
  async record(input: MovementInput, idempotencyKey: Uuid): Promise<Movement> {
    const outcome = await this.commit({ type: 'movement.record', payload: input }, idempotencyKey);
    return this.required(outcome.movements[0]?.id ?? input.movementId);
  }

  async revise(
    input: MovementInput,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Movement> {
    await this.commit({ type: 'movement.revise', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.movementId);
  }

  async void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Movement> {
    await this.commit(
      { type: 'movement.void', payload: { movementId: id } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(id);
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

  private async required(id: Uuid): Promise<Movement> {
    const found = await this.get(id);
    if (!found) throw new StoreError('NOT_FOUND', `movement ${id} not found`);
    return found;
  }
}
