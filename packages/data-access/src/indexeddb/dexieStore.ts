import { LedgerEntrySchema, type LedgerEntry, type Uuid } from '@expense-planner/contracts';
import { Dexie, type Table, type Transaction } from 'dexie';
import {
  DEFAULT_PAGE_SIZE,
  StoreError,
  TABLE_NAMES,
  checkExpectedVersion,
  validated,
  type EntryListOptions,
  type ListOptions,
  type LocalStore,
  type Page,
  type StoreTx,
  type StoredCommand,
  type TableName,
  type TableRecords,
} from '../store.ts';

type EntryRow = LedgerEntry & { seq?: number };

/**
 * IndexedDB schema versions, tracked separately from SQLite. Records are stored as
 * validated objects; ledger entries get an auto-increment `seq` for append order.
 */
class ExpenseDb extends Dexie {
  declare profile: Table<TableRecords['profile'], string>;
  declare wallets: Table<TableRecords['wallets'], string>;
  declare categories: Table<TableRecords['categories'], string>;
  declare transactions: Table<TableRecords['transactions'], string>;
  declare transfers: Table<TableRecords['transfers'], string>;
  declare ledgerEntries: Table<EntryRow, number>;
  declare commands: Table<StoredCommand, string>;
  declare meta: Table<{ key: string; value: string }, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      profile: 'id, [ownerId+id]',
      wallets: 'id, [ownerId+id]',
      categories: 'id, [ownerId+id]',
      transactions: 'id, [ownerId+id], [ownerId+occurredAt], walletId',
      transfers: 'id, [ownerId+id], [ownerId+occurredAt]',
      ledgerEntries: '++seq, &id, [ownerId+seq], walletId, sourceId',
      commands: 'key',
      meta: 'key',
    });
  }

  table_<N extends TableName>(name: N): Table<TableRecords[N], string> {
    return this[name] as unknown as Table<TableRecords[N], string>;
  }
}

function page<T>(rows: T[], limit: number, cursorOf: (row: T) => string): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, next: rows.length > limit && last !== undefined ? cursorOf(last) : null };
}

/**
 * Every operation goes through the explicit Dexie transaction, not Dexie's implicit zone,
 * which is lost across nested native async functions ("Transaction committed too early").
 */
class DexieTx implements StoreTx {
  constructor(private readonly trans: Transaction) {}

  private records<N extends TableName>(name: N): Table<TableRecords[N], string> {
    return this.trans.table(name) as Table<TableRecords[N], string>;
  }

  private get entries(): Table<EntryRow, number> {
    return this.trans.table('ledgerEntries') as Table<EntryRow, number>;
  }

  private get commands(): Table<StoredCommand, string> {
    return this.trans.table('commands') as Table<StoredCommand, string>;
  }

  private get meta(): Table<{ key: string; value: string }, string> {
    return this.trans.table('meta') as Table<{ key: string; value: string }, string>;
  }

  async get<N extends TableName>(table: N, id: Uuid): Promise<TableRecords[N] | null> {
    return (await this.records(table).get(id)) ?? null;
  }

  async list<N extends TableName>(table: N, o: ListOptions): Promise<Page<TableRecords[N]>> {
    const limit = o.limit ?? DEFAULT_PAGE_SIZE;
    const rows = await this.records(table)
      .where('[ownerId+id]')
      .between([o.ownerId, o.after ?? Dexie.minKey], [o.ownerId, Dexie.maxKey], !o.after, true)
      .filter((r) => o.includeDeleted === true || r.deletedAt === null)
      .limit(limit + 1)
      .toArray();
    return page(rows, limit, (r) => r.id);
  }

  async put<N extends TableName>(
    table: N,
    record: TableRecords[N],
    expectedVersion: number | null,
  ): Promise<void> {
    const valid = validated(table, record);
    const stored = (await this.records(table).get(valid.id)) ?? null;
    checkExpectedVersion(table, valid.id, stored, expectedVersion);
    await this.records(table).put(valid);
  }

  async appendEntries(entries: readonly LedgerEntry[]): Promise<void> {
    for (const entry of entries) {
      const parsed = LedgerEntrySchema.safeParse(entry);
      if (!parsed.success) {
        throw new StoreError('VALIDATION_ERROR', `invalid ledger entry ${entry.id}`);
      }
      if ((await this.entries.where('id').equals(entry.id).count()) > 0) {
        throw new StoreError('VALIDATION_ERROR', `ledger entry ${entry.id} exists`);
      }
      await this.entries.add({ ...parsed.data });
    }
  }

  async listEntries(o: EntryListOptions): Promise<Page<LedgerEntry>> {
    const limit = o.limit ?? DEFAULT_PAGE_SIZE;
    const after = o.after ? Number(o.after) : null;
    const rows = await this.entries
      .where('[ownerId+seq]')
      .between([o.ownerId, after ?? Dexie.minKey], [o.ownerId, Dexie.maxKey], after === null, true)
      .filter(
        (e) =>
          (o.walletId === undefined || e.walletId === o.walletId) &&
          (o.sourceId === undefined || e.sourceId === o.sourceId),
      )
      .limit(limit + 1)
      .toArray();
    const result = page(rows, limit, (r) => String(r.seq));
    return {
      items: result.items.map((row) => {
        const entry = { ...row };
        delete entry.seq;
        return entry;
      }),
      next: result.next,
    };
  }

  async getCommand(key: string): Promise<StoredCommand | null> {
    return (await this.commands.get(key)) ?? null;
  }

  async putCommand(command: StoredCommand): Promise<void> {
    await this.commands.add(command);
  }

  async getMeta(key: string): Promise<string | null> {
    return (await this.meta.get(key))?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.meta.put({ key, value });
  }
}

export interface DexieStoreOptions {
  /**
   * Called when the browser closes this connection: another tab upgraded the schema
   * (versionchange in Chromium/Firefox, 'close' in WebKit; EP-003a). Ask the user to reload.
   */
  onClosedByBrowser?: () => void;
}

/** IndexedDB database name for one local profile (DECISIONS.md, EP-005). */
export function indexedDbName(profileId: string): string {
  return `expense-planner-${profileId}`;
}

export async function openDexieStore(
  name: string,
  options: DexieStoreOptions = {},
): Promise<LocalStore> {
  const db = new ExpenseDb(name);
  let notified = false;
  const closed = () => {
    if (!notified) options.onClosedByBrowser?.();
    notified = true;
  };
  db.on('versionchange', closed);
  db.on('close', closed);
  await db.open();
  const tables = [...TABLE_NAMES.map((t) => db.table_(t)), db.ledgerEntries, db.commands, db.meta];
  return {
    kind: 'indexeddb',
    transaction: (work) => db.transaction('rw', tables, (trans) => work(new DexieTx(trans))),
    close: () => {
      notified = true;
      db.close();
      return Promise.resolve();
    },
  };
}
