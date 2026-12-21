// Change events (ADR-015): published after each committed write so screens re-read. Sync
// pulls and other-tab changes publish the same events. Screens never patch caches by hand.

export type ChangedEntity =
  | 'profile'
  | 'settings'
  | 'wallets'
  | 'categories'
  | 'transactions'
  | 'ledger'
  | 'templates'
  | 'budgets'
  | 'recurring'
  | 'rates'
  | 'people'
  | 'debts'
  /** EP-094: bill photos. */
  | 'photos'
  /** EP-095: savings goals. */
  | 'goals'
  /** EP-039: tags and events (ADR-045). */
  | 'tags'
  | 'events'
  /** EP-041: payment cards (ADR-032). Member budgets publish 'budgets'. */
  | 'cards'
  /** EP-045: merchants and products (ADR-053). */
  | 'merchants'
  | 'products'
  /** EP-042: assets, valuations and ownership changes (ADR-023). */
  | 'assets'
  /** EP-043: gold holdings, trades and prices (ADR-031). */
  | 'holdings';

/**
 * EP-040 and EP-058: what the family figures (S08 member budgets, S14 spending, S22) read, so a
 * screen showing them refreshes when any of it changes.
 */
export const FAMILY_ENTITIES: readonly ChangedEntity[] = [
  'transactions',
  'ledger',
  'categories',
  'budgets',
  'people',
  'wallets',
];

/**
 * EP-045: what S31 and S32 read (merchant spending, prices from receipts), so their screens
 * refresh when any of it changes. Receipts publish 'transactions'.
 */
export const MERCHANT_ENTITIES: readonly ChangedEntity[] = [
  'transactions',
  'ledger',
  'merchants',
  'products',
];

/** EP-042: what S33 reads (assets, their cash and the wallets it moves). */
export const ASSET_ENTITIES: readonly ChangedEntity[] = ['assets', 'ledger', 'wallets'];

/** EP-043: what S34 reads (holdings, their trades and prices, investment wallets and rates). */
export const HOLDING_ENTITIES: readonly ChangedEntity[] = [
  'holdings',
  'ledger',
  'wallets',
  'rates',
];

export type ChangeListener = (entities: readonly ChangedEntity[]) => void;

export class ChangeEvents {
  private readonly listeners = new Set<ChangeListener>();

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(entities: readonly ChangedEntity[]): void {
    for (const listener of [...this.listeners]) listener(entities);
  }
}
