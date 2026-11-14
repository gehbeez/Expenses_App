// EP-022, D2: this device's entries from a change the server refused stay in the ledger (ADR-002)
// but count nowhere. The filter sits under every reader, so balances, daily totals (ADR-037),
// history, reports and uploads all skip them.
//
// Recurring postings derive their entry ids (ADR-027), so the other device's posting of the same
// occurrence can share an id with a held-out entry. Stored entries are never changed, so the
// server's entry is kept beside it and reads return it in its place.
import {
  HELD_OUT_ENTRIES_META,
  REPLACED_ENTRIES_META,
  parseHeldOutEntries,
  type LedgerEntry,
  type Uuid,
} from '@expense-planner/contracts';
import type { LocalStore, Page, StoreTx } from '../store.ts';

export async function readHeldOut(tx: StoreTx): Promise<Set<string>> {
  return new Set(parseHeldOutEntries(await tx.getMeta(HELD_OUT_ENTRIES_META)));
}

/** Server entries read in place of a stored entry of the same id, by id. */
export async function readReplacements(tx: StoreTx): Promise<Map<string, LedgerEntry>> {
  const raw = await tx.getMeta(REPLACED_ENTRIES_META);
  if (raw === null || raw === '') return new Map();
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return new Map();
    return new Map(Object.entries(value as Record<string, LedgerEntry>));
  } catch {
    return new Map();
  }
}

/** Adds entry ids to the held-out list. */
export async function holdOutEntries(tx: StoreTx, ids: readonly Uuid[]): Promise<void> {
  if (ids.length === 0) return;
  const held = await readHeldOut(tx);
  for (const id of ids) held.add(id);
  await tx.setMeta(HELD_OUT_ENTRIES_META, JSON.stringify([...held]));
}

/**
 * The server's entry of a held-out entry's id: it comes off the held-out list and is read in
 * place of the stored one from now on. The entry count does not change, so the caller rebuilds the
 * daily totals (`rebuildWalletDayTotals`, ADR-037).
 */
export async function replaceHeldOutEntry(tx: StoreTx, entry: LedgerEntry): Promise<void> {
  const held = await readHeldOut(tx);
  held.delete(entry.id);
  await tx.setMeta(HELD_OUT_ENTRIES_META, JSON.stringify([...held]));
  const replaced = await readReplacements(tx);
  replaced.set(entry.id, entry);
  await tx.setMeta(REPLACED_ENTRIES_META, JSON.stringify(Object.fromEntries(replaced)));
}

interface View {
  held: Set<string>;
  replaced: Map<string, LedgerEntry>;
}

/** A transaction whose entry reads leave out held-out entries and show replacements. */
export function heldOutTx(inner: StoreTx): StoreTx {
  let cached: Promise<View> | null = null;
  const view = () =>
    (cached ??= Promise.all([readHeldOut(inner), readReplacements(inner)]).then(
      ([held, replaced]) => ({ held, replaced }),
    ));
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === 'listEntries') {
        return async (options: Parameters<StoreTx['listEntries']>[0]) => {
          const page: Page<LedgerEntry> = await target.listEntries(options);
          const { held, replaced } = await view();
          if (held.size === 0 && replaced.size === 0) return page;
          const fits = (e: LedgerEntry) =>
            (options.walletId === undefined || e.walletId === options.walletId) &&
            (options.sourceId === undefined || e.sourceId === options.sourceId);
          const items = page.items
            .filter((e) => !held.has(e.id))
            .map((e) => replaced.get(e.id) ?? e)
            .filter(fits);
          // A replacement in another wallet than its stored entry: listed with that wallet's last
          // page, so each of a wallet's entries is read once.
          if (page.next === null && options.walletId !== undefined) {
            const shown = new Set(page.items.map((e) => e.id));
            for (const entry of replaced.values()) {
              if (entry.walletId === options.walletId && !shown.has(entry.id)) {
                const stored = await target.listEntries({
                  ownerId: options.ownerId,
                  sourceId: entry.sourceId,
                  limit: 1000,
                });
                const original = stored.items.find((e) => e.id === entry.id);
                if (original && original.walletId !== entry.walletId) items.push(entry);
              }
            }
          }
          return { ...page, items };
        };
      }
      if (prop === 'countEntries') {
        return async (ownerId: Uuid) =>
          (await target.countEntries(ownerId)) - (await view()).held.size;
      }
      if (prop === 'setMeta') {
        return async (key: string, value: string) => {
          await target.setMeta(key, value);
          if (key === HELD_OUT_ENTRIES_META || key === REPLACED_ENTRIES_META) cached = null;
        };
      }
      const value: unknown = Reflect.get(target, prop, receiver);
      return typeof value === 'function'
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

/** The same store, with held-out entries left out of every read. Snapshots keep everything. */
export function heldOutStore(store: LocalStore): LocalStore {
  return {
    kind: store.kind,
    transaction: (work) => store.transaction((tx) => work(heldOutTx(tx))),
    snapshot: () => store.snapshot(),
    replaceAll: (snapshot) => store.replaceAll(snapshot),
    close: () => store.close(),
  };
}
