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
  | 'cards';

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
