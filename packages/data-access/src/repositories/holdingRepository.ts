import {
  HOLDING_PRICE_SCHEMA_VERSION,
  type CurrencyCode,
  type GoldForm,
  type GoldPurity,
  type Holding,
  type HoldingPrice,
  type HoldingTrade,
  type LedgerCommand,
  type LocalDate,
  type Uuid,
  type WeightUnit,
} from '@expense-planner/contracts';
import type { LedgerSuccess } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

type Payload<T extends LedgerCommand['type']> = Extract<LedgerCommand, { type: T }>['payload'];

/** A manual price as the form gives it (ADR-031). */
export interface HoldingPriceInput {
  form: GoldForm;
  purity: GoldPurity;
  unit: WeightUnit;
  currency: CurrencyCode;
  priceMinor: number;
  date: LocalDate;
  note: string | null;
}

/**
 * Gold holdings (EP-043; ADR-023, ADR-031). A holding and its trades change only through ledger
 * commands with the idempotency key of the user's action (EP-115), so a retry posts nothing more
 * and the sync server replays them with the same rules. Prices post nothing: added or deleted.
 */
export class HoldingRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Holding | null> {
    return this.store.transaction(async (tx) => {
      const holding = await tx.get('holdings', id);
      return holding && holding.ownerId === this.ctx.ownerId ? holding : null;
    });
  }

  /** Every holding, deleted ones included, in id order. */
  list(): Promise<Holding[]> {
    return this.store.transaction((tx) => readAll(tx, 'holdings', this.ctx.ownerId));
  }

  /** Every trade, voided ones included (Q3: trades are never removed). */
  listTrades(): Promise<HoldingTrade[]> {
    return this.store.transaction((tx) => readAll(tx, 'holding_trades', this.ctx.ownerId));
  }

  getTrade(id: Uuid): Promise<HoldingTrade | null> {
    return this.store.transaction(async (tx) => {
      const trade = await tx.get('holding_trades', id);
      return trade && trade.ownerId === this.ctx.ownerId ? trade : null;
    });
  }

  async buy(input: Payload<'holding.buy'>, idempotencyKey: Uuid): Promise<HoldingTrade> {
    await this.commit({ type: 'holding.buy', payload: input }, idempotencyKey);
    return this.requiredTrade(input.tradeId);
  }

  async sell(input: Payload<'holding.sell'>, idempotencyKey: Uuid): Promise<HoldingTrade> {
    await this.commit({ type: 'holding.sell', payload: input }, idempotencyKey);
    return this.requiredTrade(input.tradeId);
  }

  async voidTrade(trade: HoldingTrade, idempotencyKey: Uuid): Promise<HoldingTrade> {
    await this.commit(
      { type: 'holding.voidTrade', payload: { holdingId: trade.holdingId, tradeId: trade.id } },
      idempotencyKey,
      trade.version,
    );
    return this.requiredTrade(trade.id);
  }

  async annotate(
    input: Payload<'holding.annotate'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Holding> {
    await this.commit(
      { type: 'holding.annotate', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(input.holdingId);
  }

  async delete(holdingId: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Holding> {
    await this.commit(
      { type: 'holding.void', payload: { holdingId } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(holdingId);
  }

  /** Live prices. */
  async listPrices(): Promise<HoldingPrice[]> {
    const all = await this.store.transaction((tx) =>
      readAll(tx, 'holding_prices', this.ctx.ownerId),
    );
    return all.filter((p) => p.deletedAt === null);
  }

  /** Adds a price; the id comes from the caller, so a retried add adds one. Posts nothing. */
  addPrice(id: Uuid, input: HoldingPriceInput): Promise<HoldingPrice> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('holding_prices', id);
      if (existing) {
        if (existing.ownerId !== this.ctx.ownerId) throw new StoreError('FORBIDDEN', 'not yours');
        return existing;
      }
      const now = this.ctx.now();
      const row: HoldingPrice = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: HOLDING_PRICE_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        kind: 'gold',
        form: input.form,
        purity: input.purity,
        unit: input.unit,
        currency: input.currency,
        priceMinor: input.priceMinor,
        date: input.date,
        note: input.note,
      };
      await tx.put('holding_prices', row, null);
      return row;
    });
  }

  deletePrice(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const row = await tx.get('holding_prices', id);
      if (!row || row.ownerId !== this.ctx.ownerId || row.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `holding_prices ${id} not found`);
      }
      if (row.version !== expectedVersion) {
        throw new StoreError('VERSION_CONFLICT', `holding_prices ${id}: version ${row.version}`);
      }
      const now = this.ctx.now();
      await tx.put(
        'holding_prices',
        {
          ...row,
          deletedAt: now,
          updatedAt: now,
          version: row.version + 1,
          deviceId: this.ctx.deviceId,
        },
        row.version,
      );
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

  private async required(id: Uuid): Promise<Holding> {
    const holding = await this.get(id);
    if (!holding) throw new StoreError('NOT_FOUND', `holding ${id} not found`);
    return holding;
  }

  private async requiredTrade(id: Uuid): Promise<HoldingTrade> {
    const trade = await this.getTrade(id);
    if (!trade) throw new StoreError('NOT_FOUND', `trade ${id} not found`);
    return trade;
  }
}
