import {
  PAYMENT_CARD_SCHEMA_VERSION,
  type CardKind,
  type PaymentCard,
  type Uuid,
} from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** What the card form edits. The wallet is fixed once saved. */
export type PaymentCardInput = Pick<
  PaymentCard,
  'walletId' | 'kind' | 'nickname' | 'network' | 'last4' | 'expiryMonth' | 'expiryYear'
>;

/** The card kind each wallet type may hold (ADR-032): debit on bank and other, credit on credit. */
export function cardKindFor(walletType: string): CardKind | null {
  if (walletType === 'credit') return 'credit';
  if (walletType === 'bank' || walletType === 'other') return 'debit';
  return null;
}

/**
 * Debit and credit cards (EP-041, ADR-032 as amended 2026-12-11). A card is a label on its
 * wallet's transactions: nothing here posts, touches the ledger or holds a balance. A wallet may
 * hold several. Archived, never deleted, so records that name a card keep it.
 */
export class PaymentCardRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Live cards, archived ones included, oldest first. */
  async list(): Promise<PaymentCard[]> {
    const all = await this.store.transaction((tx) =>
      readAll(tx, 'payment_cards', this.ctx.ownerId),
    );
    return all
      .filter((c) => c.deletedAt === null)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  }

  async get(id: Uuid): Promise<PaymentCard | null> {
    const found = await this.store.transaction((tx) => tx.get('payment_cards', id));
    return found && found.ownerId === this.ctx.ownerId && found.deletedAt === null ? found : null;
  }

  /** Creates a card; the id comes from the caller, so a retried save creates one. */
  create(id: Uuid, input: PaymentCardInput): Promise<PaymentCard> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('payment_cards', id);
      if (existing) return existing;
      const wallet = await tx.get('wallets', input.walletId);
      if (!wallet || wallet.ownerId !== this.ctx.ownerId || wallet.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `wallet ${input.walletId} not found`);
      }
      if (cardKindFor(wallet.type) !== input.kind) {
        throw new StoreError(
          'VALIDATION_ERROR',
          `a ${wallet.type} wallet takes no ${input.kind} card`,
        );
      }
      const now = this.ctx.now();
      const card: PaymentCard = {
        ...input,
        id,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: PAYMENT_CARD_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        nickname: input.nickname.trim(),
        archivedAt: null,
      };
      await tx.put('payment_cards', card, null);
      return card;
    });
  }

  update(
    id: Uuid,
    input: Omit<PaymentCardInput, 'walletId' | 'kind'>,
    expectedVersion: number,
  ): Promise<PaymentCard> {
    return this.write(id, expectedVersion, (c) => ({
      ...c,
      ...input,
      nickname: input.nickname.trim(),
    }));
  }

  archive(id: Uuid, expectedVersion: number): Promise<PaymentCard> {
    return this.write(id, expectedVersion, (c) =>
      c.archivedAt === null ? { ...c, archivedAt: this.ctx.now() } : c,
    );
  }

  restore(id: Uuid, expectedVersion: number): Promise<PaymentCard> {
    return this.write(id, expectedVersion, (c) => ({ ...c, archivedAt: null }));
  }

  private write(
    id: Uuid,
    expectedVersion: number,
    change: (c: PaymentCard) => PaymentCard,
  ): Promise<PaymentCard> {
    return this.store.transaction(async (tx) => {
      const found = await tx.get('payment_cards', id);
      if (!found || found.ownerId !== this.ctx.ownerId || found.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `card ${id} not found`);
      }
      if (found.version !== expectedVersion) {
        throw new StoreError(
          'VERSION_CONFLICT',
          `card ${id}: expected version ${expectedVersion}, found ${found.version}`,
        );
      }
      const next = change(found);
      if (JSON.stringify(next) === JSON.stringify(found)) return found;
      const touched: PaymentCard = {
        ...next,
        version: found.version + 1,
        updatedAt: this.ctx.now(),
        deviceId: this.ctx.deviceId,
      };
      await tx.put('payment_cards', touched, found.version);
      return touched;
    });
  }
}
