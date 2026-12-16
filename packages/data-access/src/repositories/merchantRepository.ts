import {
  MERCHANT_SCHEMA_VERSION,
  MerchantSchema,
  PRODUCT_SCHEMA_VERSION,
  ProductSchema,
  type Merchant,
  type Product,
  type Uuid,
} from '@expense-planner/contracts';
import {
  cleanName,
  merchantId,
  normalizeMerchantName,
  productId,
  productKey,
} from '@expense-planner/domain';
import { StoreError, readAll, type StoreTx, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';
import { tombstoneLinks } from './tagRepository.ts';

/** A rename onto a name another merchant or product already has (ADR-053, M7: no merging). */
export class NameInUseError extends StoreError {
  constructor(readonly existingId: Uuid) {
    super('VALIDATION_ERROR', `another record (${existingId}) already has that name`);
    this.name = 'NameInUseError';
  }
}

/** Tries before giving up on a free derived id; reached only by a long chain of renames. */
const MAX_ID_ATTEMPTS = 50;

export interface MerchantInput {
  name: string;
  note: string | null;
  rating: number | null;
}

export interface ProductInput {
  name: string;
  brand: string | null;
  defaultUnit: string | null;
}

const optional = (value: string | null): string | null => {
  const clean = value === null ? '' : cleanName(value);
  return clean === '' ? null : clean;
};

/**
 * Merchants (ADR-053, EP-045). Nothing here touches the ledger or a transaction. A merchant's id
 * comes from its normalized name, so making it again, or on another device, gives the same record.
 */
export class MerchantRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Merchant | null> {
    return this.store.transaction(async (tx) => {
      const m = await tx.get('merchants', id);
      return m && m.ownerId === this.ctx.ownerId && m.deletedAt === null ? m : null;
    });
  }

  /** Every merchant not deleted, by name then id. */
  async list(): Promise<Merchant[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'merchants', this.ctx.ownerId));
    return all
      .filter((m) => m.deletedAt === null)
      .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  }

  /** The live merchant with this name, case and spaces ignored, or null. */
  findByName(name: string): Promise<Merchant | null> {
    return this.store.transaction((tx) => this.liveWithName(tx, cleanName(name)));
  }

  /**
   * The merchant with this name, made if there is none. A name already in use gives the existing
   * merchant unchanged; a deleted one with the same id comes back with this input.
   */
  create(input: MerchantInput): Promise<Merchant> {
    const next = this.valid(input);
    return this.store.transaction(async (tx) => {
      const same = await this.liveWithName(tx, next.name);
      if (same) return same;
      const now = this.ctx.now();
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
        const id = merchantId(
          this.ctx.ownerId,
          attempt === 0 ? next.name : `${next.name}\u0000${attempt}`,
        );
        const existing = await tx.get('merchants', id);
        if (existing && existing.deletedAt === null) continue;
        const merchant: Merchant = existing
          ? {
              ...existing,
              ...next,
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
              schemaVersion: MERCHANT_SCHEMA_VERSION,
              version: 0,
              deletedAt: null,
              deviceId: this.ctx.deviceId,
              ...next,
            };
        await tx.put('merchants', merchant, existing ? existing.version : null);
        return merchant;
      }
      throw new StoreError('INTERNAL_ERROR', 'no free merchant id');
    });
  }

  /** Changes name, note or rating and keeps the id; refused onto a name another merchant has. */
  update(id: Uuid, input: MerchantInput, expectedVersion: number): Promise<Merchant> {
    const next = this.valid(input);
    return this.store.transaction(async (tx) => {
      const current = await this.live(tx, id, expectedVersion);
      const same = await this.liveWithName(tx, next.name);
      if (same && same.id !== id) throw new NameInUseError(same.id);
      if (
        current.name === next.name &&
        current.note === next.note &&
        current.rating === next.rating
      ) {
        return current;
      }
      const saved: Merchant = {
        ...current,
        ...next,
        version: current.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
      };
      await tx.put('merchants', saved, current.version);
      return saved;
    });
  }

  /** Tombstones the merchant and its links in one write; records and receipts stay as they are. */
  delete(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const current = await this.live(tx, id, expectedVersion);
      await tombstoneLinks(tx, this.ctx, { targetId: id }, (l) => l.targetType === 'merchant');
      const now = this.ctx.now();
      await tx.put(
        'merchants',
        {
          ...current,
          deletedAt: now,
          updatedAt: now,
          version: current.version + 1,
          deviceId: this.ctx.deviceId,
        },
        current.version,
      );
    });
  }

  private valid(input: MerchantInput): MerchantInput {
    const next = { name: cleanName(input.name), note: optional(input.note), rating: input.rating };
    const parsed = MerchantSchema.pick({ name: true, note: true, rating: true }).safeParse(next);
    if (!parsed.success) throw new StoreError('VALIDATION_ERROR', 'merchant:invalid');
    return next;
  }

  private async liveWithName(tx: StoreTx, name: string): Promise<Merchant | null> {
    const key = normalizeMerchantName(name);
    const all = await readAll(tx, 'merchants', this.ctx.ownerId);
    return all.find((m) => m.deletedAt === null && normalizeMerchantName(m.name) === key) ?? null;
  }

  private async live(tx: StoreTx, id: Uuid, expectedVersion: number): Promise<Merchant> {
    const m = await tx.get('merchants', id);
    if (!m || m.ownerId !== this.ctx.ownerId || m.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `merchant ${id} not found`);
    }
    if (m.version !== expectedVersion) {
      throw new StoreError(
        'VERSION_CONFLICT',
        `merchant ${id}: expected version ${expectedVersion}, found ${m.version}`,
      );
    }
    return m;
  }
}

/** Products (ADR-053, EP-045): unique by name and brand, with a derived id; prices are views. */
export class ProductRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  get(id: Uuid): Promise<Product | null> {
    return this.store.transaction(async (tx) => {
      const p = await tx.get('products', id);
      return p && p.ownerId === this.ctx.ownerId && p.deletedAt === null ? p : null;
    });
  }

  /** Every product not deleted, by name, brand, then id. */
  async list(): Promise<Product[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'products', this.ctx.ownerId));
    return all
      .filter((p) => p.deletedAt === null)
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) ||
          (a.brand ?? '').localeCompare(b.brand ?? '') ||
          (a.id < b.id ? -1 : 1),
      );
  }

  /** The product with this name and brand, made if there is none; one in use is returned. */
  create(input: ProductInput): Promise<Product> {
    const next = this.valid(input);
    return this.store.transaction(async (tx) => {
      const same = await this.liveWithKey(tx, next);
      if (same) return same;
      const now = this.ctx.now();
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
        const id = productId(
          this.ctx.ownerId,
          attempt === 0 ? next.name : `${next.name}\u0000${attempt}`,
          next.brand,
        );
        const existing = await tx.get('products', id);
        if (existing && existing.deletedAt === null) continue;
        const product: Product = existing
          ? {
              ...existing,
              ...next,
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
              schemaVersion: PRODUCT_SCHEMA_VERSION,
              version: 0,
              deletedAt: null,
              deviceId: this.ctx.deviceId,
              ...next,
            };
        await tx.put('products', product, existing ? existing.version : null);
        return product;
      }
      throw new StoreError('INTERNAL_ERROR', 'no free product id');
    });
  }

  /** Changes name, brand or unit and keeps the id; refused onto a name and brand in use. */
  update(id: Uuid, input: ProductInput, expectedVersion: number): Promise<Product> {
    const next = this.valid(input);
    return this.store.transaction(async (tx) => {
      const current = await this.live(tx, id, expectedVersion);
      const same = await this.liveWithKey(tx, next);
      if (same && same.id !== id) throw new NameInUseError(same.id);
      if (
        current.name === next.name &&
        current.brand === next.brand &&
        current.defaultUnit === next.defaultUnit
      ) {
        return current;
      }
      const saved: Product = {
        ...current,
        ...next,
        version: current.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
      };
      await tx.put('products', saved, current.version);
      return saved;
    });
  }

  /** Tombstones the product; receipt items naming it keep their own description and price. */
  delete(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const current = await this.live(tx, id, expectedVersion);
      const now = this.ctx.now();
      await tx.put(
        'products',
        {
          ...current,
          deletedAt: now,
          updatedAt: now,
          version: current.version + 1,
          deviceId: this.ctx.deviceId,
        },
        current.version,
      );
    });
  }

  private valid(input: ProductInput): ProductInput {
    const next = {
      name: cleanName(input.name),
      brand: optional(input.brand),
      defaultUnit: optional(input.defaultUnit),
    };
    const parsed = ProductSchema.pick({ name: true, brand: true, defaultUnit: true }).safeParse(
      next,
    );
    if (!parsed.success) throw new StoreError('VALIDATION_ERROR', 'product:invalid');
    return next;
  }

  private async liveWithKey(tx: StoreTx, input: ProductInput): Promise<Product | null> {
    const key = productKey(input.name, input.brand);
    const all = await readAll(tx, 'products', this.ctx.ownerId);
    return all.find((p) => p.deletedAt === null && productKey(p.name, p.brand) === key) ?? null;
  }

  private async live(tx: StoreTx, id: Uuid, expectedVersion: number): Promise<Product> {
    const p = await tx.get('products', id);
    if (!p || p.ownerId !== this.ctx.ownerId || p.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `product ${id} not found`);
    }
    if (p.version !== expectedVersion) {
      throw new StoreError(
        'VERSION_CONFLICT',
        `product ${id}: expected version ${expectedVersion}, found ${p.version}`,
      );
    }
    return p;
  }
}
