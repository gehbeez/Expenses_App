import type {
  Debt,
  DebtInput,
  DebtPaymentInput,
  DebtSettlement,
  LedgerCommand,
  Uuid,
} from '@expense-planner/contracts';
import type { LedgerSuccess } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

type Payload<T extends LedgerCommand['type']> = Extract<LedgerCommand, { type: T }>['payload'];

/** When a write-off happened (ADR-005). */
export type DebtWhen = Omit<Payload<'debt.writeOff'>, 'debtId'>;

/**
 * Debts and their payments (ADR-004, ADR-021, EP-016). Every write is a ledger command with the
 * idempotency key of the user's action, so a retry posts nothing more and the sync server can
 * replay it with the same limits.
 */
export class DebtRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Debt | null> {
    return this.store.transaction(async (tx) => {
      const debt = await tx.get('debts', id);
      return debt && debt.ownerId === this.ctx.ownerId ? debt : null;
    });
  }

  /** Every debt, voided ones included, in id order. */
  list(): Promise<Debt[]> {
    return this.store.transaction((tx) => readAll(tx, 'debts', this.ctx.ownerId));
  }

  /** Every payment, voided ones included, in id order. */
  listSettlements(): Promise<DebtSettlement[]> {
    return this.store.transaction((tx) => readAll(tx, 'debt_settlements', this.ctx.ownerId));
  }

  /** One debt's payments, voided ones included, in id order. */
  settlementsOf(debtId: Uuid): Promise<DebtSettlement[]> {
    return this.store.transaction((tx) =>
      tx.listSettlementsFor({ ownerId: this.ctx.ownerId, debtId }),
    );
  }

  getSettlement(id: Uuid): Promise<DebtSettlement | null> {
    return this.store.transaction(async (tx) => {
      const s = await tx.get('debt_settlements', id);
      return s && s.ownerId === this.ctx.ownerId ? s : null;
    });
  }

  async open(input: DebtInput, idempotencyKey: Uuid): Promise<Debt> {
    await this.commit({ type: 'debt.open', payload: input }, idempotencyKey);
    return this.required(input.debtId);
  }

  async revise(
    input: Payload<'debt.revise'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit({ type: 'debt.revise', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.debtId);
  }

  async annotate(
    input: Payload<'debt.annotate'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit({ type: 'debt.annotate', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.debtId);
  }

  async void(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Debt> {
    await this.commit(
      { type: 'debt.void', payload: { debtId: id } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(id);
  }

  async settle(input: DebtPaymentInput, idempotencyKey: Uuid): Promise<DebtSettlement> {
    await this.commit({ type: 'debt.settle', payload: input }, idempotencyKey);
    const settlement = await this.getSettlement(input.settlementId);
    if (!settlement)
      throw new StoreError('NOT_FOUND', `settlement ${input.settlementId} not found`);
    return settlement;
  }

  async voidSettlement(
    id: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<DebtSettlement> {
    await this.commit(
      { type: 'debt.voidSettlement', payload: { settlementId: id } },
      idempotencyKey,
      expectedVersion,
    );
    const settlement = await this.getSettlement(id);
    if (!settlement) throw new StoreError('NOT_FOUND', `settlement ${id} not found`);
    return settlement;
  }

  async writeOff(
    id: Uuid,
    when: DebtWhen,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit(
      { type: 'debt.writeOff', payload: { debtId: id, ...when } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(id);
  }

  async reopen(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Debt> {
    await this.commit(
      { type: 'debt.reopen', payload: { debtId: id } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(id);
  }

  /** EP-038 (ADR-021): the purchase, its debt, down payment and charges in one command. */
  async createFinancedPurchase(
    input: Payload<'financedPurchase.create'>,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit({ type: 'financedPurchase.create', payload: input }, idempotencyKey);
    return this.required(input.debtId);
  }

  /** EP-038: `expectedVersion` is the purchase's version. */
  async correctFinancedPurchase(
    input: Payload<'financedPurchase.correct'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<LedgerSuccess> {
    return this.commit(
      { type: 'financedPurchase.correct', payload: input },
      idempotencyKey,
      expectedVersion,
    );
  }

  async addCharge(
    input: Payload<'debt.addCharge'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit({ type: 'debt.addCharge', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.debtId);
  }

  async voidCharge(
    input: Payload<'debt.voidCharge'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit({ type: 'debt.voidCharge', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.debtId);
  }

  async rebateCharge(
    input: Payload<'debt.rebateCharge'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit(
      { type: 'debt.rebateCharge', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(input.debtId);
  }

  async settleEarly(
    input: Payload<'debt.settleEarly'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Debt> {
    await this.commit(
      { type: 'debt.settleEarly', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(input.debtId);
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

  private async required(id: Uuid): Promise<Debt> {
    const found = await this.get(id);
    if (!found) throw new StoreError('NOT_FOUND', `debt ${id} not found`);
    return found;
  }
}
