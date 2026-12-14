// EP-021: the outbox. While this profile is linked to a cloud account, every local
// transaction that writes records adds one outbox item in the same transaction (plan section 2).
// Nothing is recorded for a profile that is not linked.
import type {
  ChangeSet,
  LedgerCommand,
  LedgerEntry,
  RecordRevision,
  SyncRecord,
  SyncTable,
  Uuid,
} from '@expense-planner/contracts';
import { SYNC_TABLES } from '@expense-planner/contracts';
import type { IdGenerator } from '@expense-planner/domain';
import {
  DEVICE_ONLY_META_PREFIX,
  readAll,
  type AppendOptions,
  type PutOptions,
  type LocalStore,
  type Page,
  type StoreTx,
  type TableName,
} from '../store.ts';
import { heldOutStore } from './heldOut.ts';

export const LINK_META = `${DEVICE_ONLY_META_PREFIX}link`;
export const OUTBOX_SEQ_META = `${DEVICE_ONLY_META_PREFIX}outboxSeq`;
/** Highest server_seq applied by pulls (ADR-007: moved only with its page's local commit). */
export const CURSOR_META = `${DEVICE_ONLY_META_PREFIX}cursor`;
/** Sync status: pause reason and last sync time (`SyncState`). */
export const SYNC_STATE_META = `${DEVICE_ONLY_META_PREFIX}sync`;

/** Rows per baseline page (D7). */
export const BASELINE_PAGE_ROWS = 500;

export interface OutboxItem {
  change: ChangeSet;
  /** `parked`: the server refused it; it waits for review (EP-022) or a merge (D5). */
  status: 'pending' | 'parked';
  /** The server's code (`SYNC_REJECTIONS`). */
  code?: string;
  /** For `REJECTED`: the ledger's own code. */
  ledgerCode?: string;
  message?: string;
  /** `table:id` of every record the change writes; later changes to them wait behind it. */
  touches: string[];
  /**
   * The stored record each written record was based on (null for a new one): for the field merge
   * of settings records (D5), and to show the synced copy again when a change is set aside
   * (EP-022, D2). Items queued before EP-022 hold settings records only.
   */
  bases: Record<string, Record<string, unknown> | null>;
}

export const recordKey = (table: string, id: string): string => `${table}:${id}`;

/** True when the profile in this database is linked to a cloud account (EP-020). */
export async function isLinked(tx: StoreTx): Promise<boolean> {
  const raw = await tx.getMeta(LINK_META);
  if (raw === null || raw === '') return false;
  try {
    const link = JSON.parse(raw) as { profileId?: unknown };
    return typeof link.profileId === 'string';
  } catch {
    return false;
  }
}

/** Adds an item at the end of the outbox. Keys are zero-padded so key order is append order. */
export async function appendOutbox(tx: StoreTx, item: OutboxItem): Promise<string> {
  const seq = Number((await tx.getMeta(OUTBOX_SEQ_META)) ?? '0') + 1;
  await tx.setMeta(OUTBOX_SEQ_META, String(seq));
  const key = String(seq).padStart(12, '0');
  await tx.putSyncItem('outbox', key, item);
  return key;
}

const SYNC_TABLE_SET = new Set<string>(SYNC_TABLES);

/** Collects what one transaction writes. */
class Recorder {
  readonly records = new Map<string, SyncRecord>();
  readonly bases: OutboxItem['bases'] = {};
  readonly entries: LedgerEntry[] = [];
  readonly revisions: RecordRevision[] = [];
  command: LedgerCommand | null = null;
  ids: Uuid[] = [];

  constructor(private readonly inner: StoreTx) {}

  get empty(): boolean {
    return this.records.size === 0 && this.entries.length === 0 && this.revisions.length === 0;
  }

  tx(): StoreTx {
    const inner = this.inner;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const recorder = this;
    return new Proxy(inner, {
      get(target, prop, receiver) {
        if (prop === 'put') {
          return async (
            table: TableName,
            record: { id: Uuid },
            expectedVersion: number | null,
            options?: PutOptions,
          ) => {
            const before = SYNC_TABLE_SET.has(table) ? await target.get(table, record.id) : null;
            await target.put(table, record as never, expectedVersion, options);
            if (!SYNC_TABLE_SET.has(table)) return;
            const stored = await target.get(table, record.id);
            if (stored === null) return;
            const key = recordKey(table, record.id);
            const earlier = recorder.records.get(key);
            recorder.records.set(key, {
              table: table as SyncTable,
              // A record written twice in one transaction keeps the first base.
              baseVersion: earlier ? earlier.baseVersion : expectedVersion,
              record: stored,
            });
            if (!earlier) recorder.bases[key] = before;
          };
        }
        if (prop === 'appendEntries') {
          return async (entries: readonly LedgerEntry[], options?: AppendOptions) => {
            await target.appendEntries(entries, options);
            recorder.entries.push(...entries);
          };
        }
        if (prop === 'appendRevisions') {
          return async (revisions: readonly RecordRevision[], options?: AppendOptions) => {
            await target.appendRevisions(revisions, options);
            recorder.revisions.push(...revisions);
          };
        }
        if (prop === 'noteCommand') {
          return (command: LedgerCommand, ids: readonly Uuid[]) => {
            recorder.command = command;
            recorder.ids = [...ids];
          };
        }
        const value: unknown = Reflect.get(target, prop, receiver);
        return typeof value === 'function'
          ? (value as (...a: unknown[]) => unknown).bind(target)
          : value;
      },
    });
  }

  item(newId: () => Uuid): OutboxItem {
    const records = [...this.records.values()];
    return {
      change: {
        key: this.command ? this.command.idempotencyKey : `change:${newId()}`,
        kind: 'change',
        command: this.command,
        ids: this.ids,
        records,
        entries: this.entries,
        revisions: this.revisions,
        processed: [],
      },
      status: 'pending',
      touches: [...this.records.keys()],
      bases: this.bases,
    };
  }
}

/** A store that writes outbox items for transactions on a linked profile (EP-021). */
export interface RecordingStore extends LocalStore {
  /** The same store without recording: for applying pulled rows (EP-021). */
  readonly unrecorded: LocalStore;
}

export function recordingStore(base: LocalStore, ids: IdGenerator): RecordingStore {
  // EP-022, D2: every read below skips held-out entries, recorded or not.
  const store = heldOutStore(base);
  return {
    kind: store.kind,
    unrecorded: store,
    transaction: (work) =>
      store.transaction(async (tx) => {
        if (!(await isLinked(tx))) return work(tx);
        const recorder = new Recorder(tx);
        const result = await work(recorder.tx());
        if (!recorder.empty)
          await appendOutbox(
            tx,
            recorder.item(() => ids.newId()),
          );
        return result;
      }),
    snapshot: () => store.snapshot(),
    replaceAll: (snapshot) => store.replaceAll(snapshot),
    close: () => store.close(),
  };
}

async function allEntries(tx: StoreTx, ownerId: Uuid): Promise<LedgerEntry[]> {
  const all: LedgerEntry[] = [];
  let after: string | null = null;
  do {
    const page: Page<LedgerEntry> = await tx.listEntries({ ownerId, after, limit: 1000 });
    all.push(...page.items);
    after = page.next;
  } while (after !== null);
  return all;
}

/**
 * Queues this profile's data as it is now, as baseline pages of at most 500 rows (D7), ahead of
 * any later change. Each record travels with its entries and revisions, so a page can be checked
 * on its own (D2), and records come in `SYNC_TABLES` order, so a refund follows its expense.
 * `skipProfile`: the profile row is already on the server (case A).
 */
export async function enqueueBaseline(
  tx: StoreTx,
  ownerId: Uuid,
  ids: IdGenerator,
  options: { skipProfile: boolean },
): Promise<number> {
  const entries = await allEntries(tx, ownerId);
  const entriesOf = new Map<Uuid, LedgerEntry[]>();
  for (const e of entries) {
    const list = entriesOf.get(e.sourceId) ?? [];
    list.push(e);
    entriesOf.set(e.sourceId, list);
  }
  let page: ChangeSet | null = null;
  let rows = 0;
  let pages = 0;
  const touches: string[] = [];
  const flush = async () => {
    if (page === null) return;
    await appendOutbox(tx, { change: page, status: 'pending', touches: [...touches], bases: {} });
    pages += 1;
    page = null;
    rows = 0;
    touches.length = 0;
  };
  for (const table of SYNC_TABLES) {
    if (table === 'profile' && options.skipProfile) continue;
    for (const record of await readAll(tx, table, ownerId)) {
      const own = entriesOf.get(record.id) ?? [];
      const revisions =
        table === 'transactions' || table === 'transfers'
          ? await tx.listRevisions({ ownerId, recordId: record.id })
          : [];
      const size = 1 + own.length + revisions.length;
      if (page !== null && rows + size > BASELINE_PAGE_ROWS) await flush();
      page ??= {
        key: `change:${ids.newId()}`,
        kind: 'baseline',
        command: null,
        ids: [],
        records: [],
        entries: [],
        revisions: [],
        processed: [],
      };
      const current: ChangeSet = page;
      current.records.push({
        table,
        baseVersion: null,
        record: record,
      });
      current.entries.push(...own);
      current.revisions.push(...revisions);
      touches.push(recordKey(table, record.id));
      rows += size;
    }
  }
  await flush();
  return pages;
}

/** Removes the outbox, the cursor and every parked or held row (Delete cloud data, D7). */
export async function clearSyncState(tx: StoreTx): Promise<void> {
  await tx.clearSyncItems('outbox');
  await tx.clearSyncItems('conflict');
  await tx.clearSyncItems('holding');
  await tx.setMeta(CURSOR_META, '0');
  await tx.setMeta(SYNC_STATE_META, '');
}
