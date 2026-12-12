import {
  WALLET_DETAILS_SCHEMA_VERSION,
  type Uuid,
  type WalletDetails,
} from '@expense-planner/contracts';
import { walletDetailsId } from '@expense-planner/domain';
import { StoreError, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** The fields a wallet's details hold; null clears one. */
export type WalletDetailsInput = Partial<
  Pick<
    WalletDetails,
    | 'bankName'
    | 'accountLast4'
    | 'creditLimitMinor'
    | 'statementDay'
    | 'paymentDueDay'
    | 'dueReminderDaysBefore'
  >
>;

const CREDIT_TERMS = [
  'creditLimitMinor',
  'statementDay',
  'paymentDueDay',
  'dueReminderDaysBefore',
] as const;

const EMPTY = {
  bankName: null,
  accountLast4: null,
  creditLimitMinor: null,
  statementDay: null,
  paymentDueDay: null,
  dueReminderDaysBefore: null,
} as const;

function stamped(
  ctx: RepositoryContext,
  current: WalletDetails,
  next: WalletDetails,
): WalletDetails | null {
  if (JSON.stringify(next) === JSON.stringify(current)) return null;
  return {
    ...next,
    version: current.version + 1,
    updatedAt: ctx.now(),
    deviceId: ctx.deviceId,
  };
}

/**
 * Clears a wallet's credit terms in the caller's transaction (ADR-032: terms exist only on a credit
 * wallet). Used when the wallet's type changes away from credit. Bank details stay.
 */
export async function clearCreditTerms(
  tx: StoreTx,
  walletId: Uuid,
  ctx: RepositoryContext,
): Promise<void> {
  const current = await tx.get('wallet_details', walletDetailsId(walletId));
  if (!current || current.ownerId !== ctx.ownerId || current.deletedAt !== null) return;
  const next = stamped(ctx, current, {
    ...current,
    creditLimitMinor: null,
    statementDay: null,
    paymentDueDay: null,
    dueReminderDaysBefore: null,
  });
  if (next) await tx.put('wallet_details', next, current.version);
}

/**
 * A wallet's bank details and credit terms (EP-041, ADR-032 as amended; Batch 11 option A). One
 * record per wallet, its id derived from the wallet's, so details are never duplicated and two
 * devices adding them offline make the same record. Labels and terms only: nothing here touches the
 * ledger or a balance. The record follows its wallet: kept while the wallet is archived or deleted,
 * so a restored wallet has its details back, and never written for a wallet that is not there.
 */
export class WalletDetailsRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  async get(walletId: Uuid): Promise<WalletDetails | null> {
    const found = await this.store.transaction((tx) =>
      tx.get('wallet_details', walletDetailsId(walletId)),
    );
    return found && found.ownerId === this.ctx.ownerId && found.deletedAt === null ? found : null;
  }

  /**
   * Sets the given fields, creating the record when needed. A save that changes nothing writes
   * nothing. Credit terms are refused on a wallet that is not a credit wallet.
   */
  set(walletId: Uuid, input: WalletDetailsInput): Promise<WalletDetails> {
    return this.store.transaction(async (tx) => {
      const wallet = await tx.get('wallets', walletId);
      if (!wallet || wallet.ownerId !== this.ctx.ownerId || wallet.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `wallet ${walletId} not found`);
      }
      const changes: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(input) as [string, unknown][]) {
        if (value === undefined) continue;
        changes[field] = typeof value === 'string' ? value.trim() || null : value;
      }
      if (
        wallet.type !== 'credit' &&
        CREDIT_TERMS.some((f) => changes[f] !== undefined && changes[f] !== null)
      ) {
        throw new StoreError('VALIDATION_ERROR', 'credit terms are for credit wallets');
      }
      const id = walletDetailsId(walletId);
      const current = await tx.get('wallet_details', id);
      if (current && current.ownerId !== this.ctx.ownerId) {
        throw new StoreError('NOT_FOUND', `wallet ${walletId} not found`);
      }
      if (!current) {
        const now = this.ctx.now();
        const created: WalletDetails = {
          ...EMPTY,
          ...changes,
          id,
          ownerId: this.ctx.ownerId,
          walletId,
          createdAt: now,
          updatedAt: now,
          schemaVersion: WALLET_DETAILS_SCHEMA_VERSION,
          version: 0,
          deletedAt: null,
          deviceId: this.ctx.deviceId,
        };
        await tx.put('wallet_details', created, null);
        return created;
      }
      const next = stamped(this.ctx, current, { ...current, ...changes, deletedAt: null });
      if (!next) return current;
      await tx.put('wallet_details', next, current.version);
      return next;
    });
  }
}
