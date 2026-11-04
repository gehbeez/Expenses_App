import type { LocalStore } from '../store.ts';

/**
 * Small per-profile settings (EP-012: "checklist dismissed"), kept in the database's meta
 * table under a "setting." prefix. Not synced yet (EP-021 decides); no migration needed.
 */
export class SettingsRepository {
  constructor(private readonly store: LocalStore) {}

  get(key: string): Promise<string | null> {
    return this.store.transaction((tx) => tx.getMeta(`setting.${key}`));
  }

  set(key: string, value: string): Promise<void> {
    return this.store.transaction((tx) => tx.setMeta(`setting.${key}`, value));
  }
}
