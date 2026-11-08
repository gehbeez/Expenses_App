import {
  EXCHANGE_RATE_SCHEMA_VERSION,
  type CurrencyCode,
  type DecimalRate,
  type ExchangeRate,
  type LocalDate,
  type Uuid,
} from '@expense-planner/contracts';
import { exchangeRateId } from '@expense-planner/domain';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

export interface ExchangeRateInput {
  currency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  rate: DecimalRate;
  setOn: LocalDate;
}

/**
 * Manual exchange rates (EP-030, ADR-038). One live rate per pair, with an id derived from the
 * pair, so setting a pair again changes that record (or brings a deleted one back) and two devices
 * never hold two. Nothing here posts to the ledger or changes a saved transfer.
 */
export class ExchangeRateRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Live rates, by currency then quote currency. */
  list(): Promise<ExchangeRate[]> {
    return this.store.transaction(async (tx) =>
      (await readAll(tx, 'exchange_rates', this.ctx.ownerId))
        .filter((r) => r.deletedAt === null)
        .sort(
          (a, b) =>
            a.currency.localeCompare(b.currency) || a.quoteCurrency.localeCompare(b.quoteCurrency),
        ),
    );
  }

  /**
   * Creates or changes the pair's rate. `expectedVersion` is the version the form read, or null
   * for a pair with no live rate; a mismatch is a CONFLICT, as elsewhere.
   */
  set(input: ExchangeRateInput, expectedVersion: number | null): Promise<ExchangeRate> {
    if (input.currency === input.quoteCurrency) {
      return Promise.reject(new StoreError('VALIDATION_ERROR', 'a rate needs two currencies'));
    }
    return this.store.transaction(async (tx) => {
      const id = exchangeRateId(this.ctx.ownerId, input.currency, input.quoteCurrency);
      const existing = await tx.get('exchange_rates', id);
      const live = existing && existing.deletedAt === null ? existing : null;
      if ((live?.version ?? null) !== expectedVersion) {
        throw new StoreError('VERSION_CONFLICT', `exchange rate ${id} changed since it was read`);
      }
      const now = this.ctx.now();
      const next: ExchangeRate = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        schemaVersion: EXCHANGE_RATE_SCHEMA_VERSION,
        version: existing ? existing.version + 1 : 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        currency: input.currency,
        quoteCurrency: input.quoteCurrency,
        rate: input.rate,
        setOn: input.setOn,
        source: 'manual',
      };
      // A tombstoned pair comes back as the same record, one version later.
      await tx.put('exchange_rates', next, existing ? existing.version : null);
      return next;
    });
  }

  delete(id: Uuid, expectedVersion: number): Promise<void> {
    return this.store.transaction(async (tx) => {
      const found = await tx.get('exchange_rates', id);
      if (!found || found.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `exchange rate ${id} not found`);
      }
      const now = this.ctx.now();
      await tx.put(
        'exchange_rates',
        {
          ...found,
          deletedAt: now,
          updatedAt: now,
          version: found.version + 1,
          deviceId: this.ctx.deviceId,
        },
        expectedVersion,
      );
    });
  }
}
