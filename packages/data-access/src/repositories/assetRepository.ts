import {
  ASSET_CO_OWNER_SCHEMA_VERSION,
  ASSET_EVENT_SCHEMA_VERSION,
  ASSET_OWNERSHIP_SCHEMA_VERSION,
  ASSET_VALUATION_SCHEMA_VERSION,
  type Asset,
  type AssetEvent,
  type AssetOwnership,
  type AssetValuation,
  type LedgerCommand,
  type LocalDate,
  type Uuid,
} from '@expense-planner/contracts';
import { ownershipProblem, type LedgerSuccess } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';
import { tombstoneLinks } from './tagRepository.ts';

type Payload<T extends LedgerCommand['type']> = Extract<LedgerCommand, { type: T }>['payload'];

/** A valuation or ownership change as the S33 forms give it. */
export interface AssetRowInput {
  assetId: Uuid;
  date: LocalDate;
  note: string | null;
}

/** An asset rule that refused a row, so the screen can say which (Q2). */
export type AssetRowRule =
  /** Valuations and ownership changes are added while the asset is held. */
  | 'disposed'
  /** A row is dated on or after the acquisition. */
  | 'beforeAcquired'
  /** ADR-029: the user's and co-owners' shares would pass 100% on some date. */
  | 'overAllocated'
  /** ADR-029: a part sale would sell more than the share held on its date. */
  | 'soldMoreThanHeld'
  /** A co-owner is a person of this profile. */
  | 'person';

export class AssetRowError extends StoreError {
  constructor(
    readonly rule: AssetRowRule,
    message: string,
  ) {
    super('VALIDATION_ERROR', message);
    this.name = 'AssetRowError';
  }
}

type AssetRowTable = 'asset_valuations' | 'asset_ownership';

/** A damage record as the S33 form gives it (ADR-029). */
export interface AssetEventInput {
  assetId: Uuid;
  date: LocalDate;
  description: string;
  note: string | null;
}

/**
 * Assets (EP-042 part 1; ADR-019, ADR-023). The asset record and its cash change only through
 * ledger commands with the idempotency key of the user's action, so a retry posts nothing more
 * and the sync server replays them with the same rules. Valuations and ownership changes post
 * nothing: they are dated rows, added or deleted, never edited (Q2).
 */
export class AssetRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Asset | null> {
    return this.store.transaction(async (tx) => {
      const asset = await tx.get('assets', id);
      return asset && asset.ownerId === this.ctx.ownerId ? asset : null;
    });
  }

  /** Every asset, deleted ones included, in id order. */
  list(): Promise<Asset[]> {
    return this.store.transaction((tx) => readAll(tx, 'assets', this.ctx.ownerId));
  }

  /** Live valuations of every asset. */
  async listValuations(): Promise<AssetValuation[]> {
    const all = await this.store.transaction((tx) =>
      readAll(tx, 'asset_valuations', this.ctx.ownerId),
    );
    return all.filter((v) => v.deletedAt === null);
  }

  /** Live ownership changes of every asset. */
  async listOwnership(): Promise<AssetOwnership[]> {
    const all = await this.store.transaction((tx) =>
      readAll(tx, 'asset_ownership', this.ctx.ownerId),
    );
    return all.filter((o) => o.deletedAt === null);
  }

  async acquire(input: Payload<'asset.acquire'>, idempotencyKey: Uuid): Promise<Asset> {
    await this.commit({ type: 'asset.acquire', payload: input }, idempotencyKey);
    return this.required(input.assetId);
  }

  /** EP-117 (ADR-054): an asset bought with a loan or in installments, with its debt. */
  async acquireFinanced(
    input: Payload<'asset.acquireFinanced'>,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit({ type: 'asset.acquireFinanced', payload: input }, idempotencyKey);
    return this.required(input.assetId);
  }

  /** EP-117 (ADR-054): corrects a financed asset's price through its financed principal. */
  async correctFinanced(
    input: Payload<'asset.correctFinanced'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit(
      { type: 'asset.correctFinanced', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(input.assetId);
  }

  async revise(
    input: Payload<'asset.revise'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit({ type: 'asset.revise', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.assetId);
  }

  async annotate(
    input: Payload<'asset.annotate'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit({ type: 'asset.annotate', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.assetId);
  }

  async dispose(
    input: Payload<'asset.dispose'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit({ type: 'asset.dispose', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.assetId);
  }

  /** ADR-029: total price, known cost of an asset acquired without cash, depreciation. */
  async setDetails(
    input: Payload<'asset.setDetails'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit(
      { type: 'asset.setDetails', payload: input },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(input.assetId);
  }

  /** ADR-029, F2: all of the share sold, the movement being the net of selling costs. */
  async sellAll(
    input: Payload<'asset.sellAll'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit({ type: 'asset.sellAll', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.assetId);
  }

  /** ADR-029, F2: part of the share sold. */
  async sellPart(
    input: Payload<'asset.sellPart'>,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit({ type: 'asset.sellPart', payload: input }, idempotencyKey, expectedVersion);
    return this.required(input.assetId);
  }

  /** Undoes a part sale: its movement is voided; the sale stays in the history. */
  async undoPartSale(
    assetId: Uuid,
    saleId: Uuid,
    expectedVersion: number,
    idempotencyKey: Uuid,
  ): Promise<Asset> {
    await this.commit(
      { type: 'asset.undoPartSale', payload: { assetId, saleId } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(assetId);
  }

  async reopen(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<Asset> {
    await this.commit(
      { type: 'asset.reopen', payload: { assetId: id } },
      idempotencyKey,
      expectedVersion,
    );
    return this.required(id);
  }

  /**
   * Q1: deletes an asset with no live cash, then its valuations, ownership changes and links.
   * The records it was linked to stay. A retry after the first step finishes the second.
   */
  async delete(id: Uuid, expectedVersion: number, idempotencyKey: Uuid): Promise<void> {
    await this.commit(
      { type: 'asset.void', payload: { assetId: id } },
      idempotencyKey,
      expectedVersion,
    );
    await this.store.transaction(async (tx) => {
      for (const table of ['asset_valuations', 'asset_ownership'] as const) {
        for (const row of await this.liveRows(tx, table, id)) {
          await tx.put(table, this.deleted(row), row.version);
        }
      }
      for (const row of await readAll(tx, 'asset_events', this.ctx.ownerId)) {
        if (row.assetId === id && row.deletedAt === null) {
          await tx.put('asset_events', this.deleted(row), row.version);
        }
      }
      await tombstoneLinks(tx, this.ctx, { targetId: id }, (l) => l.targetType === 'asset');
      await tombstoneLinks(tx, this.ctx, { sourceId: id }, (l) => l.sourceType === 'asset');
    });
  }

  /** Adds a valuation; the id comes from the caller, so a retried save adds one (Q2). */
  addValuation(id: Uuid, input: AssetRowInput & { valueMinor: number }): Promise<AssetValuation> {
    return this.addRow('asset_valuations', id, input, (base) => ({
      ...base,
      schemaVersion: ASSET_VALUATION_SCHEMA_VERSION,
      valueMinor: input.valueMinor,
    }));
  }

  /**
   * Adds an ownership change; the id comes from the caller (Q2). With `personId` it is a named
   * co-owner's share from that date (0 ends it), stored at version 2 (ADR-029). Refused when the
   * shares would pass 100% on some date, or a part sale would sell more than was held.
   */
  addOwnership(
    id: Uuid,
    input: AssetRowInput & { basisPoints: number; personId?: Uuid | null },
  ): Promise<AssetOwnership> {
    const personId = input.personId ?? null;
    return this.addRow(
      'asset_ownership',
      id,
      input,
      (base) => ({
        ...base,
        schemaVersion: personId ? ASSET_CO_OWNER_SCHEMA_VERSION : ASSET_OWNERSHIP_SCHEMA_VERSION,
        basisPoints: input.basisPoints,
        ...(personId ? { personId } : {}),
      }),
      async (tx, asset, row) => {
        if (personId) {
          const person = await tx.get('people', personId);
          if (!person || person.ownerId !== this.ctx.ownerId || person.deletedAt !== null) {
            throw new AssetRowError('person', `person ${personId} not found`);
          }
        }
        const rows = await this.liveRows(tx, 'asset_ownership', asset.id);
        const problem = ownershipProblem(asset, [...rows, row] as AssetOwnership[]);
        if (problem) throw new AssetRowError(problem, `asset ${asset.id}: ${problem}`);
      },
    );
  }

  deleteValuation(id: Uuid, expectedVersion: number): Promise<void> {
    return this.deleteRow('asset_valuations', id, expectedVersion);
  }

  deleteOwnership(id: Uuid, expectedVersion: number): Promise<void> {
    return this.deleteRow('asset_ownership', id, expectedVersion);
  }

  /** Live damage records of every asset (ADR-029). */
  async listEvents(): Promise<AssetEvent[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'asset_events', this.ctx.ownerId));
    return all.filter((e) => e.deletedAt === null);
  }

  /**
   * Adds or changes a damage record. It posts nothing and changes no valuation (ADR-029); the id
   * comes from the caller, so a retried add adds one. A sold or closed asset can still record
   * damage from before it left, dated on or after the acquisition.
   */
  saveEvent(id: Uuid, input: AssetEventInput, expectedVersion: number | null): Promise<AssetEvent> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('asset_events', id);
      if (existing && existing.ownerId !== this.ctx.ownerId) {
        throw new StoreError('FORBIDDEN', 'not yours');
      }
      if (existing && expectedVersion === null) return existing;
      if (existing && existing.version !== expectedVersion) {
        throw new StoreError('VERSION_CONFLICT', `asset_events ${id}: version ${existing.version}`);
      }
      if (!existing && expectedVersion !== null) {
        throw new StoreError('NOT_FOUND', `asset_events ${id} not found`);
      }
      const asset = await this.liveAsset(tx, existing?.assetId ?? input.assetId);
      if (input.date < asset.occurredLocalDate) {
        throw new AssetRowError('beforeAcquired', 'asset_events: dated before the acquisition');
      }
      if (
        existing &&
        existing.deletedAt === null &&
        existing.date === input.date &&
        existing.description === input.description &&
        existing.note === input.note
      ) {
        return existing;
      }
      const now = this.ctx.now();
      const row: AssetEvent = existing
        ? {
            ...existing,
            date: input.date,
            description: input.description,
            note: input.note,
            updatedAt: now,
            version: existing.version + 1,
            deviceId: this.ctx.deviceId,
          }
        : {
            id,
            ownerId: this.ctx.ownerId,
            createdAt: now,
            updatedAt: now,
            schemaVersion: ASSET_EVENT_SCHEMA_VERSION,
            version: 0,
            deletedAt: null,
            deviceId: this.ctx.deviceId,
            assetId: input.assetId,
            date: input.date,
            kind: 'damage',
            description: input.description,
            note: input.note,
          };
      await tx.put('asset_events', row, existing ? existing.version : null);
      return row;
    });
  }

  deleteEvent(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const row = await tx.get('asset_events', id);
      if (!row || row.ownerId !== this.ctx.ownerId || row.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `asset_events ${id} not found`);
      }
      if (row.version !== expectedVersion) {
        throw new StoreError('VERSION_CONFLICT', `asset_events ${id}: version ${row.version}`);
      }
      await tx.put('asset_events', this.deleted(row), row.version);
    });
  }

  private addRow<N extends AssetRowTable>(
    table: N,
    id: Uuid,
    input: AssetRowInput,
    build: (base: Omit<AssetValuation, 'valueMinor'>) => AssetValuation | AssetOwnership,
    check?: (tx: StoreTx, asset: Asset, row: AssetValuation | AssetOwnership) => Promise<void>,
  ): Promise<N extends 'asset_valuations' ? AssetValuation : AssetOwnership> {
    type Row = N extends 'asset_valuations' ? AssetValuation : AssetOwnership;
    return this.store.transaction(async (tx) => {
      const existing = await tx.get(table, id);
      if (existing) {
        if (existing.ownerId !== this.ctx.ownerId) throw new StoreError('FORBIDDEN', 'not yours');
        return existing as Row;
      }
      const asset = await this.heldAsset(tx, input.assetId);
      if (input.date < asset.occurredLocalDate) {
        throw new AssetRowError('beforeAcquired', `${table}: dated before the acquisition`);
      }
      const now = this.ctx.now();
      const row = build({
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: 1,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        assetId: input.assetId,
        date: input.date,
        note: input.note,
      });
      await check?.(tx, asset, row);
      await tx.put(table, row as never, null);
      return row as Row;
    });
  }

  private deleteRow(table: AssetRowTable, id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const row = await tx.get(table, id);
      if (!row || row.ownerId !== this.ctx.ownerId || row.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `${table} ${id} not found`);
      }
      if (row.version !== expectedVersion) {
        throw new StoreError('VERSION_CONFLICT', `${table} ${id}: version ${row.version}`);
      }
      const asset = await this.heldAsset(tx, row.assetId);
      if (table === 'asset_ownership') {
        // ADR-029: removing a row may not leave shares above 100% or a sale above the share.
        const rest = (await this.liveRows(tx, 'asset_ownership', asset.id)).filter(
          (r) => r.id !== id,
        );
        // A history already wrong (two devices, ADR-029) can still be put right.
        const problem = ownershipProblem(asset, rest as AssetOwnership[]);
        if (problem && !ownershipProblem(asset, [...rest, row] as AssetOwnership[])) {
          throw new AssetRowError(problem, `asset ${asset.id}: ${problem}`);
        }
      }
      await tx.put(table, this.deleted(row), row.version);
    });
  }

  /** The asset a row belongs to, live and still held (not sold or closed). */
  private async heldAsset(tx: StoreTx, assetId: Uuid): Promise<Asset> {
    const asset = await this.liveAsset(tx, assetId);
    if (asset.disposal !== null) throw new AssetRowError('disposed', `asset ${assetId} is closed`);
    return asset;
  }

  private async liveAsset(tx: StoreTx, assetId: Uuid): Promise<Asset> {
    const asset = await tx.get('assets', assetId);
    if (
      !asset ||
      asset.ownerId !== this.ctx.ownerId ||
      asset.deletedAt !== null ||
      asset.status === 'void'
    ) {
      throw new StoreError('NOT_FOUND', `asset ${assetId} not found`);
    }
    return asset;
  }

  private async liveRows<N extends AssetRowTable>(
    tx: StoreTx,
    table: N,
    assetId: Uuid,
  ): Promise<(AssetValuation | AssetOwnership)[]> {
    const all = await readAll(tx, table, this.ctx.ownerId);
    return all.filter((r) => r.assetId === assetId && r.deletedAt === null);
  }

  private deleted<T extends AssetValuation | AssetOwnership | AssetEvent>(row: T): T {
    const now = this.ctx.now();
    return {
      ...row,
      deletedAt: now,
      updatedAt: now,
      version: row.version + 1,
      deviceId: this.ctx.deviceId,
    };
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

  private async required(id: Uuid): Promise<Asset> {
    const found = await this.get(id);
    if (!found) throw new StoreError('NOT_FOUND', `asset ${id} not found`);
    return found;
  }
}
