import {
  type LedgerEntry,
  type RecordLink,
  type RecordRevision,
  type Uuid,
} from '@expense-planner/contracts';
import { addEntryToDayTotal, type WalletDayTotal } from '@expense-planner/domain';
import { Dexie, type Table, type Transaction } from 'dexie';
import {
  DEFAULT_PAGE_SIZE,
  StoreError,
  TABLE_NAMES,
  checkExpectedVersion,
  occurredCursor,
  parseOccurredCursor,
  recordForWrite,
  checkNotHeld,
  type PutOptions,
  validatedRevision,
  type DatedTableName,
  type OccurredListOptions,
  type EntryListOptions,
  type LinkListOptions,
  type ListOptions,
  type LocalStore,
  type Page,
  type OccurrenceLookup,
  type RefundLookup,
  type SettlementLookup,
  type AttachmentLookup,
  type SubjectLookup,
  type RevisionListOptions,
  type StoreTx,
  type StoreSnapshot,
  type StoredCommand,
  type AppendOptions,
  entrySchemaFor,
  type SyncItem,
  type SyncItemKind,
  type TableName,
  type TableRecords,
  snapshotMeta,
  writeSnapshot,
} from '../store.ts';

type EntryRow = LedgerEntry & { seq?: number };
type DayTotalRow = WalletDayTotal & { ownerId: Uuid };
type RevisionRow = RecordRevision & { seq?: number };

/** IndexedDB schema v1 (EP-005); later versions only add upgrade steps. */
export const INDEXEDDB_SCHEMA_V1 = {
  profile: 'id, [ownerId+id]',
  wallets: 'id, [ownerId+id]',
  categories: 'id, [ownerId+id]',
  transactions: 'id, [ownerId+id], [ownerId+occurredAt], walletId',
  transfers: 'id, [ownerId+id], [ownerId+occurredAt]',
  ledgerEntries: '++seq, &id, [ownerId+seq], walletId, sourceId',
  commands: 'key',
  meta: 'key',
} as const;

/** Newest schema version declared in ExpenseDb below. Raise it with every new version. */
export const INDEXEDDB_SCHEMA_VERSION = 26;

/**
 * IndexedDB schema versions, tracked separately from SQLite. Records are stored as
 * validated objects; ledger entries get an auto-increment `seq` for append order.
 */
export class ExpenseDb extends Dexie {
  declare profile: Table<TableRecords['profile'], string>;
  declare wallets: Table<TableRecords['wallets'], string>;
  declare categories: Table<TableRecords['categories'], string>;
  declare transactions: Table<TableRecords['transactions'], string>;
  declare transfers: Table<TableRecords['transfers'], string>;
  declare templates: Table<TableRecords['templates'], string>;
  declare budgets: Table<TableRecords['budgets'], string>;
  declare movements: Table<TableRecords['movements'], string>;
  declare refunds: Table<TableRecords['refunds'], string>;
  declare record_links: Table<TableRecords['record_links'], string>;
  declare recurring_rules: Table<TableRecords['recurring_rules'], string>;
  declare recurring_rule_versions: Table<TableRecords['recurring_rule_versions'], string>;
  declare recurring_occurrences: Table<TableRecords['recurring_occurrences'], string>;
  declare exchange_rates: Table<TableRecords['exchange_rates'], string>;
  declare people: Table<TableRecords['people'], string>;
  declare debts: Table<TableRecords['debts'], string>;
  declare debt_settlements: Table<TableRecords['debt_settlements'], string>;
  declare attachments: Table<TableRecords['attachments'], string>;
  declare goals: Table<TableRecords['goals'], string>;
  declare goal_entries: Table<TableRecords['goal_entries'], string>;
  declare tags: Table<TableRecords['tags'], string>;
  declare events: Table<TableRecords['events'], string>;
  declare dashboard_preferences: Table<TableRecords['dashboard_preferences'], string>;
  declare profile_settings: Table<TableRecords['profile_settings'], string>;
  declare debt_schedule_versions: Table<TableRecords['debt_schedule_versions'], string>;
  declare debt_schedule_items: Table<TableRecords['debt_schedule_items'], string>;
  declare member_budgets: Table<TableRecords['member_budgets'], string>;
  declare payment_cards: Table<TableRecords['payment_cards'], string>;
  declare wallet_details: Table<TableRecords['wallet_details'], string>;
  declare household: Table<TableRecords['household'], string>;
  declare transaction_groups: Table<TableRecords['transaction_groups'], string>;
  declare receipts: Table<TableRecords['receipts'], string>;
  declare merchants: Table<TableRecords['merchants'], string>;
  declare products: Table<TableRecords['products'], string>;
  declare assets: Table<TableRecords['assets'], string>;
  declare asset_valuations: Table<TableRecords['asset_valuations'], string>;
  declare asset_ownership: Table<TableRecords['asset_ownership'], string>;
  declare asset_events: Table<TableRecords['asset_events'], string>;
  declare holdings: Table<TableRecords['holdings'], string>;
  declare holding_trades: Table<TableRecords['holding_trades'], string>;
  declare holding_prices: Table<TableRecords['holding_prices'], string>;
  declare recordRevisions: Table<RevisionRow, number>;
  declare ledgerEntries: Table<EntryRow, number>;
  declare walletDayTotals: Table<DayTotalRow, [string, string, string]>;
  declare commands: Table<StoredCommand, string>;
  declare meta: Table<{ key: string; value: string }, string>;
  declare syncItems: Table<SyncItem, [string, string]>;

  constructor(name: string) {
    super(name);
    this.version(1).stores(INDEXEDDB_SCHEMA_V1);
    // EP-007: same fields as SQLite migration 2; modify() visits rows in id order.
    this.version(2)
      .stores({})
      .upgrade((tx) => {
        const next = new Map<string, number>();
        const position = (group: string) => {
          const n = next.get(group) ?? 0;
          next.set(group, n + 1);
          return n;
        };
        type V1 = Record<string, unknown> & { ownerId: string; schemaVersion: number };
        return Promise.all([
          tx
            .table('wallets')
            .toCollection()
            .modify((w: V1) => {
              if (w.schemaVersion !== 1) return;
              Object.assign(w, {
                type: 'other',
                icon: null,
                sortOrder: position(`w:${w.ownerId}`),
                schemaVersion: 2,
              });
            }),
          tx
            .table('categories')
            .toCollection()
            .modify((c: V1 & { kind: string }) => {
              if (c.schemaVersion !== 1) return;
              Object.assign(c, {
                color: null,
                seedKey: null,
                sortOrder: position(`c:${c.ownerId}:${c.kind}`),
                schemaVersion: 2,
              });
            }),
        ]);
      });
    // EP-008: same as SQLite migration 3.
    this.version(3)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('profile')
          .toCollection()
          .modify((p: Record<string, unknown>) => {
            if ('name' in p) return;
            Object.assign(p, { name: null, schemaVersion: 2 });
          }),
      );
    // EP-010: same as SQLite migration 4.
    this.version(4)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('transactions')
          .toCollection()
          .modify((t: Record<string, unknown>) => {
            if ('priority' in t) return;
            Object.assign(t, { priority: null, schemaVersion: 2 });
          }),
      );
    // EP-015: same as SQLite migration 5, a new store for templates.
    this.version(5).stores({ templates: 'id, [ownerId+id]' });
    // EP-013: same as SQLite migration 6, a new store for budgets.
    this.version(6).stores({ budgets: 'id, [ownerId+id]' });
    // EP-035: same as SQLite migration 7, a new store for movements.
    this.version(7).stores({ movements: 'id, [ownerId+id], [walletId+occurredAt]' });
    // EP-036: same as SQLite migration 8, new stores for links and modification history.
    this.version(8).stores({
      record_links: 'id, [ownerId+id], sourceId, targetId',
      recordRevisions: '++seq, &id, [recordId+seq]',
    });
    // EP-063: same as SQLite migration 9, a new store for refunds.
    this.version(9).stores({
      refunds: 'id, [ownerId+id], [walletId+occurredAt], originalTransactionId',
    });
    // EP-037: same as SQLite migration 10, daily wallet totals (ADR-037), empty until the first
    // read. Also indexes that let a wallet's or record's entries be read without a full scan.
    this.version(10).stores({
      walletDayTotals: '[ownerId+walletId+localDate]',
      ledgerEntries:
        '++seq, &id, [ownerId+seq], walletId, sourceId, [walletId+seq], [sourceId+seq]',
      refunds:
        'id, [ownerId+id], [walletId+occurredAt], originalTransactionId, [ownerId+occurredAt]',
    });
    // EP-018: same as SQLite migration 11, new stores for recurring rules, versions and
    // occurrences (ADR-016). Existing data is untouched.
    this.version(11).stores({
      recurring_rules: 'id, [ownerId+id]',
      recurring_rule_versions: 'id, [ownerId+id], ruleId',
      recurring_occurrences:
        'id, [ownerId+id], &[ownerId+ruleId+scheduledDate], [ownerId+status+scheduledDate]',
    });
    // EP-030: same as SQLite migration 12, a new store for manual exchange rates (ADR-038).
    this.version(12).stores({ exchange_rates: 'id, [ownerId+id]' });
    // EP-021: same as SQLite migration 13, device-only sync state. Existing data is untouched.
    this.version(13).stores({ syncItems: '[kind+key]' });
    // EP-016: same as SQLite migration 14, stores for people, debts and debt payments.
    this.version(14).stores({
      people: 'id, [ownerId+id]',
      debts: 'id, [ownerId+id]',
      debt_settlements: 'id, [ownerId+id], debtId',
    });
    // EP-094: same as SQLite migration 15, photo rows (ADR-042). The image blobs are in a
    // database of their own (attachmentFiles.ts).
    this.version(15).stores({ attachments: 'id, [ownerId+id], subjectId' });
    // EP-095: same as SQLite migration 16, savings goals and set-aside entries (ADR-041).
    this.version(16).stores({
      goals: 'id, [ownerId+id]',
      goal_entries: 'id, [ownerId+id], goalId',
    });
    // EP-039: same as SQLite migration 17, tags and events (ADR-045).
    this.version(17).stores({ tags: 'id, [ownerId+id]', events: 'id, [ownerId+id]' });
    // EP-053: same as SQLite migration 18, Home preferences (Batch 8, D4).
    this.version(18).stores({ dashboard_preferences: 'id, [ownerId+id]' });
    // EP-038 PR B: same as SQLite migration 19, repayment schedules (ADR-021, ADR-030).
    this.version(19).stores({
      debt_schedule_versions: 'id, [ownerId+id], debtId',
      debt_schedule_items: 'id, [ownerId+id], debtId',
    });
    // EP-040 and EP-041: same as SQLite migration 20 (Batch 11, option A).
    this.version(20).stores({
      member_budgets: 'id, [ownerId+id], personId',
      payment_cards: 'id, [ownerId+id], walletId',
      wallet_details: 'id, [ownerId+id], &walletId',
      household: 'id, [ownerId+id]',
    });
    // EP-017: same as SQLite migration 21; payments are found by their purchase (ADR-022).
    this.version(21).stores({
      transactions: 'id, [ownerId+id], [ownerId+occurredAt], walletId, groupId',
      transaction_groups: 'id, [ownerId+id]',
      receipts: 'id, [ownerId+id], transactionId, groupId',
    });
    // EP-045: same as SQLite migration 22, merchants and products (ADR-053).
    this.version(22).stores({ merchants: 'id, [ownerId+id]', products: 'id, [ownerId+id]' });
    // EP-042 part 1: same as SQLite migration 23, assets and their dated rows (ADR-023).
    this.version(23).stores({
      assets: 'id, [ownerId+id]',
      asset_valuations: 'id, [ownerId+id], assetId',
      asset_ownership: 'id, [ownerId+id], assetId',
    });
    // EP-042 part 2: same as SQLite migration 24, damage records (ADR-029).
    this.version(24).stores({ asset_events: 'id, [ownerId+id], assetId' });
    // EP-043: same as SQLite migration 25, gold holdings, trades and prices (ADR-031).
    this.version(25).stores({
      holdings: 'id, [ownerId+id]',
      holding_trades: 'id, [ownerId+id], holdingId',
      holding_prices: 'id, [ownerId+id]',
    });
    // EP-103: same as SQLite migration 26, the profile settings that sync (D8).
    this.version(26).stores({ profile_settings: 'id, [ownerId+id]' });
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

  async listByOccurred<N extends DatedTableName>(
    table: N,
    o: OccurredListOptions,
  ): Promise<Page<TableRecords[N]>> {
    const limit = o.limit ?? DEFAULT_PAGE_SIZE;
    const cursor = o.after ? parseOccurredCursor(o.after) : null;
    // The compound index orders equal times by primary key, so reverse() gives id descending.
    let upper: string | typeof Dexie.maxKey = o.toAt ?? Dexie.maxKey;
    if (cursor !== null && (o.toAt == null || cursor.occurredAt < o.toAt))
      upper = cursor.occurredAt;
    const records = this.trans.table(table) as Table<TableRecords[DatedTableName], string>;
    const rows = await records
      .where('[ownerId+occurredAt]')
      .between([o.ownerId, o.fromAt ?? Dexie.minKey], [o.ownerId, upper], true, true)
      .reverse()
      .filter(
        (r) =>
          r.deletedAt === null &&
          (cursor === null ||
            r.occurredAt < cursor.occurredAt ||
            (r.occurredAt === cursor.occurredAt && r.id < cursor.id)),
      )
      .limit(limit + 1)
      .toArray();
    return page(rows as TableRecords[N][], limit, occurredCursor);
  }

  async listOccurrences(o: OccurrenceLookup): Promise<TableRecords['recurring_occurrences'][]> {
    const table = this.trans.table('recurring_occurrences') as Table<
      TableRecords['recurring_occurrences'],
      string
    >;
    const [index, key] =
      'ruleId' in o
        ? ['[ownerId+ruleId+scheduledDate]', o.ruleId]
        : ['[ownerId+status+scheduledDate]', o.status];
    const rows = await table
      .where(index)
      .between([o.ownerId, key, Dexie.minKey], [o.ownerId, key, Dexie.maxKey], true, true)
      .toArray();
    // The index orders by date; ties cannot happen for one rule, and by status they sort by id.
    return rows.sort((a, b) =>
      a.scheduledDate === b.scheduledDate
        ? a.id < b.id
          ? -1
          : 1
        : a.scheduledDate < b.scheduledDate
          ? -1
          : 1,
    );
  }

  async lastOccurrence(o: {
    ownerId: Uuid;
    ruleId: Uuid;
  }): Promise<TableRecords['recurring_occurrences'] | null> {
    const table = this.trans.table('recurring_occurrences') as Table<
      TableRecords['recurring_occurrences'],
      string
    >;
    const last = await table
      .where('[ownerId+ruleId+scheduledDate]')
      .between([o.ownerId, o.ruleId, Dexie.minKey], [o.ownerId, o.ruleId, Dexie.maxKey], true, true)
      .last();
    return last ?? null;
  }

  async listRefundsFor(o: RefundLookup): Promise<TableRecords['refunds'][]> {
    const refunds = this.trans.table('refunds') as Table<TableRecords['refunds'], string>;
    const found =
      'originalTransactionId' in o
        ? refunds.where('originalTransactionId').equals(o.originalTransactionId)
        : 'walletId' in o
          ? refunds
              .where('[walletId+occurredAt]')
              .between([o.walletId, Dexie.minKey], [o.walletId, Dexie.maxKey], true, true)
          : refunds.filter((r) => r.againstDebtId === o.againstDebtId);
    const rows = await found.filter((r) => r.ownerId === o.ownerId).toArray();
    return rows.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  async listSettlementsFor(o: SettlementLookup): Promise<TableRecords['debt_settlements'][]> {
    const table = this.trans.table('debt_settlements') as Table<
      TableRecords['debt_settlements'],
      string
    >;
    const rows = await table
      .where('debtId')
      .equals(o.debtId)
      .filter((s) => s.ownerId === o.ownerId)
      .toArray();
    return rows.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  async listAttachmentsFor(o: AttachmentLookup): Promise<TableRecords['attachments'][]> {
    const table = this.trans.table('attachments') as Table<TableRecords['attachments'], string>;
    const rows = await table
      .where('subjectId')
      .equals(o.subjectId)
      .filter((a) => a.ownerId === o.ownerId)
      .toArray();
    return rows.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  async listGroupPayments(o: SubjectLookup): Promise<TableRecords['transactions'][]> {
    const table = this.trans.table('transactions') as Table<TableRecords['transactions'], string>;
    const rows = await table
      .where('groupId')
      .equals(o.subjectId)
      .filter((t) => t.ownerId === o.ownerId)
      .toArray();
    return rows.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  async listReceiptsFor(o: SubjectLookup): Promise<TableRecords['receipts'][]> {
    const table = this.trans.table('receipts') as Table<TableRecords['receipts'], string>;
    const byTransaction = await table.where('transactionId').equals(o.subjectId).toArray();
    const byGroup = await table.where('groupId').equals(o.subjectId).toArray();
    return [...byTransaction, ...byGroup]
      .filter((r) => r.ownerId === o.ownerId)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  async put<N extends TableName>(
    table: N,
    record: TableRecords[N],
    expectedVersion: number | null,
    options?: PutOptions,
  ): Promise<void> {
    const stored = (await this.records(table).get(record.id)) ?? null;
    checkExpectedVersion(table, record.id, stored, expectedVersion);
    await checkNotHeld((key) => this.getMeta(key), table, record, options);
    await this.records(table).put(recordForWrite(table, record, stored, options));
  }

  async appendEntries(entries: readonly LedgerEntry[], options?: AppendOptions): Promise<void> {
    const schema = entrySchemaFor(options);
    for (const entry of entries) {
      const parsed = schema.safeParse(entry);
      if (!parsed.success) {
        throw new StoreError('VALIDATION_ERROR', `invalid ledger entry ${entry.id}`);
      }
      if ((await this.entries.where('id').equals(entry.id).count()) > 0) {
        throw new StoreError('VALIDATION_ERROR', `ledger entry ${entry.id} exists`);
      }
      await this.entries.add({ ...parsed.data });
      const { ownerId, walletId, occurredLocalDate } = parsed.data;
      const stored = await this.dayTotals.get([ownerId, walletId, occurredLocalDate]);
      await this.dayTotals.put({
        ownerId,
        ...addEntryToDayTotal(stored ?? null, parsed.data),
      });
    }
  }

  private get dayTotals(): Table<DayTotalRow, [string, string, string]> {
    return this.trans.table('walletDayTotals') as Table<DayTotalRow, [string, string, string]>;
  }

  private dayTotalsOf(ownerId: Uuid) {
    return this.dayTotals
      .where('[ownerId+walletId+localDate]')
      .between(
        [ownerId, Dexie.minKey, Dexie.minKey],
        [ownerId, Dexie.maxKey, Dexie.maxKey],
        true,
        true,
      );
  }

  countEntries(ownerId: Uuid): Promise<number> {
    return this.entries
      .where('[ownerId+seq]')
      .between([ownerId, Dexie.minKey], [ownerId, Dexie.maxKey], true, true)
      .count();
  }

  async listWalletDayTotals(ownerId: Uuid): Promise<WalletDayTotal[]> {
    const rows = await this.dayTotalsOf(ownerId).toArray();
    return rows.map(({ walletId, localDate, balanceDeltaMinor, entryCount }) => ({
      walletId,
      localDate,
      balanceDeltaMinor,
      entryCount,
    }));
  }

  async replaceWalletDayTotals(ownerId: Uuid, totals: readonly WalletDayTotal[]): Promise<void> {
    await this.dayTotalsOf(ownerId).delete();
    await this.dayTotals.bulkPut(totals.map((t) => ({ ownerId, ...t })));
  }

  async listEntries(o: EntryListOptions): Promise<Page<LedgerEntry>> {
    const limit = o.limit ?? DEFAULT_PAGE_SIZE;
    const after = o.after ? Number(o.after) : null;
    // The narrowest index, so a wallet's or a record's entries are read without a full scan.
    const [index, key] =
      o.sourceId !== undefined
        ? (['[sourceId+seq]', o.sourceId] as const)
        : o.walletId !== undefined
          ? (['[walletId+seq]', o.walletId] as const)
          : (['[ownerId+seq]', o.ownerId] as const);
    const rows = await this.entries
      .where(index)
      .between([key, after ?? Dexie.minKey], [key, Dexie.maxKey], after === null, true)
      .filter(
        (e) =>
          e.ownerId === o.ownerId &&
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

  async appendRevisions(
    revisions: readonly RecordRevision[],
    options?: AppendOptions,
  ): Promise<void> {
    const table = this.trans.table('recordRevisions') as Table<RevisionRow, number>;
    for (const revision of revisions) await table.add({ ...validatedRevision(revision, options) });
  }

  async listRevisions(o: RevisionListOptions): Promise<RecordRevision[]> {
    const table = this.trans.table('recordRevisions') as Table<RevisionRow, number>;
    const rows = await table
      .where('[recordId+seq]')
      .between([o.recordId, Dexie.minKey], [o.recordId, Dexie.maxKey])
      .filter((r) => r.ownerId === o.ownerId)
      .toArray();
    return rows.map((row) => {
      const revision = { ...row };
      delete revision.seq;
      return revision;
    });
  }

  async listLinks(o: LinkListOptions): Promise<RecordLink[]> {
    const [index, id] =
      'sourceId' in o.by ? ['sourceId', o.by.sourceId] : ['targetId', o.by.targetId];
    const rows = await this.records('record_links')
      .where(index)
      .equals(id)
      .filter((l) => l.ownerId === o.ownerId && (o.includeDeleted === true || l.deletedAt === null))
      .toArray();
    return rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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

  private get syncItems(): Table<SyncItem, [string, string]> {
    return this.trans.table('syncItems') as Table<SyncItem, [string, string]>;
  }

  async listSyncItems(kind: SyncItemKind, limit?: number): Promise<SyncItem[]> {
    const query = this.syncItems
      .where('[kind+key]')
      .between([kind, Dexie.minKey], [kind, Dexie.maxKey]);
    return limit === undefined ? query.toArray() : query.limit(limit).toArray();
  }

  async getSyncItem(kind: SyncItemKind, key: string): Promise<SyncItem | null> {
    return (await this.syncItems.get([kind, key])) ?? null;
  }

  async putSyncItem(kind: SyncItemKind, key: string, data: unknown): Promise<void> {
    if (data === null) await this.syncItems.delete([kind, key]);
    else await this.syncItems.put({ kind, key, data });
  }

  async clearSyncItems(kind: SyncItemKind): Promise<void> {
    await this.syncItems
      .where('[kind+key]')
      .between([kind, Dexie.minKey], [kind, Dexie.maxKey])
      .delete();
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

/**
 * Refuses a database newer than this app (ADR-018), before the declared schema can touch it.
 * Opening without declared versions reads the installed version and changes nothing.
 */
async function refuseNewerDatabase(name: string): Promise<void> {
  if (!(await Dexie.exists(name))) return;
  const installed = new Dexie(name);
  await installed.open();
  const version = installed.verno;
  installed.close();
  if (version > INDEXEDDB_SCHEMA_VERSION) {
    throw new StoreError(
      'UPGRADE_REQUIRED',
      `database version ${String(version)} is newer than this app (${String(INDEXEDDB_SCHEMA_VERSION)})`,
    );
  }
}

export async function openDexieStore(
  name: string,
  options: DexieStoreOptions = {},
): Promise<LocalStore> {
  await refuseNewerDatabase(name);
  const db = new ExpenseDb(name);
  let notified = false;
  const closed = () => {
    if (!notified) options.onClosedByBrowser?.();
    notified = true;
  };
  db.on('versionchange', closed);
  db.on('close', closed);
  await db.open();
  const tables = [
    ...TABLE_NAMES.map((t) => db.table_(t)),
    db.ledgerEntries,
    db.walletDayTotals,
    db.recordRevisions,
    db.commands,
    db.meta,
    db.syncItems,
  ];
  const withoutSeq = <T extends { seq?: number }>(row: T): Omit<T, 'seq'> => {
    const copy = { ...row };
    delete copy.seq;
    return copy;
  };
  return {
    kind: 'indexeddb',
    transaction: (work) => db.transaction('rw', tables, (trans) => work(new DexieTx(trans))),
    snapshot: () =>
      db.transaction('r', tables, async () => {
        const records = {} as Record<TableName, unknown[]>;
        for (const table of TABLE_NAMES) records[table] = await db.table_(table).toArray();
        const meta = await db.meta.toArray();
        return {
          records: records as StoreSnapshot['records'],
          entries: (await db.ledgerEntries.orderBy('seq').toArray()).map(withoutSeq),
          revisions: (await db.recordRevisions.orderBy('seq').toArray()).map(withoutSeq),
          commands: await db.commands.toArray(),
          meta: snapshotMeta(meta),
        };
      }),
    replaceAll: (snapshot) =>
      db.transaction('rw', tables, async (trans) => {
        const tx = new DexieTx(trans);
        const previous = await tx.getMeta('ledger.revision');
        for (const table of tables) await table.clear();
        await writeSnapshot(tx, snapshot, previous);
      }),
    close: () => {
      notified = true;
      db.close();
      return Promise.resolve();
    },
  };
}

/** Test helpers (ADR-018): change stored data directly, as a newer app or sync would. */
export const indexedDbRawAccess = {
  async replaceRecord(name: string, table: TableName, record: object): Promise<void> {
    const db = new Dexie(name);
    await db.open();
    await db.table(table).put(record);
    db.close();
  },
  async appendEntry(name: string, entry: object): Promise<void> {
    const db = new Dexie(name);
    await db.open();
    // A copy: Dexie writes the generated key back into the object it adds.
    await db.table('ledgerEntries').add({ ...entry });
    db.close();
  },
  makeNewer(name: string): Promise<void> {
    return new Promise((resolve, reject) => {
      // Dexie stores its version multiplied by 10.
      const request = indexedDB.open(name, (INDEXEDDB_SCHEMA_VERSION + 1) * 10);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(new Error(String(request.error)));
    });
  },
};

/** Test helper: writes v1-era records into a new database at schema v1 (migration tests). */
export async function writeIndexedDbV1Records(
  name: string,
  records: {
    wallets: object[];
    categories: object[];
    profile?: object[];
    transactions?: object[];
    entries?: object[];
  },
): Promise<void> {
  const db = new Dexie(name);
  db.version(1).stores(INDEXEDDB_SCHEMA_V1);
  await db.open();
  await db.table('wallets').bulkAdd(records.wallets);
  await db.table('categories').bulkAdd(records.categories);
  await db.table('profile').bulkAdd(records.profile ?? []);
  await db.table('transactions').bulkAdd(records.transactions ?? []);
  await db.table('ledgerEntries').bulkAdd((records.entries ?? []).map((e) => ({ ...e })));
  db.close();
}

/**
 * Deletes a profile's database (Reset data, EP-024). Other tabs holding it open get a
 * versionchange and close, so the deletion is not left blocked.
 */
export async function deleteDexieStore(name: string): Promise<void> {
  await Dexie.delete(name);
}
