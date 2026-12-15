import { TRANSACTIONS_SINCE_EXPORT } from '../ledgerStore.ts';
import type { LocalStore } from '../store.ts';

const LAST_EXPORT_AT = 'setting.export.lastAt';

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

  /** A value the sync engine keeps under its own `sync.` key, read only (EP-021, ADR-051). */
  syncMeta(key: `sync.${string}`): Promise<string | null> {
    return this.store.transaction((tx) => tx.getMeta(key));
  }

  /** The last export and the records saved since (EP-005 reminder, EP-027). */
  exportStatus(): Promise<{ lastExportAt: string | null; sinceExport: number }> {
    return this.store.transaction(async (tx) => ({
      lastExportAt: await tx.getMeta(LAST_EXPORT_AT),
      sinceExport: Number((await tx.getMeta(TRANSACTIONS_SINCE_EXPORT)) ?? '0'),
    }));
  }

  /** Records an export at `at` and restarts the count, in one transaction. */
  markExported(at: string): Promise<void> {
    return this.store.transaction(async (tx) => {
      await tx.setMeta(LAST_EXPORT_AT, at);
      await tx.setMeta(TRANSACTIONS_SINCE_EXPORT, '0');
    });
  }
}
