import {
  type LedgerEntry,
  type RecordLink,
  type RecordRevision,
  type Uuid,
} from '@expense-planner/contracts';
import {
  DEFAULT_PAGE_SIZE,
  StoreError,
  checkExpectedVersion,
  occurredCursor,
  parseOccurredCursor,
  type OccurrenceLookup,
  type RefundLookup,
  type SettlementLookup,
  type AttachmentLookup,
  type SubjectLookup,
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
  TABLE_NAMES,
  snapshotMeta,
  writeSnapshot,
} from '../store.ts';
import { migrate, type SqlDriver, type SqlMigration, type SqlValue } from './driver.ts';
import { addEntryToDayTotal, type WalletDayTotal } from '@expense-planner/domain';

interface DayTotalRow {
  wallet_id: string;
  local_date: string;
  balance_delta_minor: number;
  entry_count: number;
}

const DAY_TOTAL_SELECT =
  'SELECT wallet_id, local_date, balance_delta_minor, entry_count FROM wallet_day_totals';

const dayTotalOf = (row: DayTotalRow): WalletDayTotal => ({
  walletId: row.wallet_id,
  localDate: row.local_date,
  balanceDeltaMinor: row.balance_delta_minor,
  entryCount: row.entry_count,
});
import { SQLITE_MIGRATIONS } from './schema.ts';

/** Columns besides the shared ones, filled from the record. */
const EXTRA_COLUMNS: { [N in TableName]: (r: TableRecords[N]) => Record<string, SqlValue> } = {
  profile: () => ({}),
  wallets: () => ({}),
  categories: () => ({}),
  transactions: (r) => ({
    wallet_id: r.walletId,
    occurred_at: r.occurredAt,
    occurred_local_date: r.occurredLocalDate,
  }),
  transfers: (r) => ({ occurred_at: r.occurredAt }),
  templates: () => ({}),
  budgets: () => ({}),
  movements: (r) => ({ wallet_id: r.walletId, occurred_at: r.occurredAt }),
  refunds: (r) => ({
    wallet_id: r.walletId,
    occurred_at: r.occurredAt,
    original_transaction_id: r.originalTransactionId,
  }),
  record_links: (r) => ({ source_id: r.sourceId, target_id: r.targetId }),
  recurring_rules: () => ({}),
  recurring_rule_versions: (r) => ({ rule_id: r.ruleId }),
  recurring_occurrences: (r) => ({
    rule_id: r.ruleId,
    scheduled_date: r.scheduledDate,
    status: r.status,
  }),
  exchange_rates: () => ({}),
  people: () => ({}),
  debts: () => ({}),
  debt_settlements: (r) => ({ debt_id: r.debtId }),
  attachments: (r) => ({ subject_id: r.subjectId }),
  goals: () => ({}),
  goal_entries: (r) => ({ goal_id: r.goalId }),
  tags: () => ({}),
  events: () => ({}),
  dashboard_preferences: () => ({}),
  profile_settings: () => ({}),
  debt_schedule_versions: (r) => ({ debt_id: r.debtId }),
  debt_schedule_items: (r) => ({ debt_id: r.debtId }),
  member_budgets: (r) => ({ person_id: r.personId }),
  payment_cards: (r) => ({ wallet_id: r.walletId }),
  wallet_details: (r) => ({ wallet_id: r.walletId }),
  household: () => ({}),
  transaction_groups: () => ({}),
  receipts: (r) => ({ subject_id: r.transactionId ?? r.groupId }),
  merchants: () => ({}),
  products: () => ({}),
  assets: () => ({}),
  asset_valuations: (r) => ({ asset_id: r.assetId }),
  asset_ownership: (r) => ({ asset_id: r.assetId }),
  asset_events: (r) => ({ asset_id: r.assetId }),
  holdings: () => ({}),
  holding_trades: (r) => ({ holding_id: r.holdingId }),
  holding_prices: () => ({}),
};

function page<T>(rows: T[], limit: number, cursorOf: (row: T) => string): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, next: rows.length > limit && last !== undefined ? cursorOf(last) : null };
}

class SqliteTx implements StoreTx {
  constructor(private readonly db: SqlDriver) {}

  async get<N extends TableName>(table: N, id: Uuid): Promise<TableRecords[N] | null> {
    const [row] = await this.db.all<{ data: string }>(`SELECT data FROM ${table} WHERE id = ?`, [
      id,
    ]);
    return row ? (JSON.parse(row.data) as TableRecords[N]) : null;
  }

  async list<N extends TableName>(table: N, o: ListOptions): Promise<Page<TableRecords[N]>> {
    const limit = o.limit ?? DEFAULT_PAGE_SIZE;
    const where = ['owner_id = ?'];
    const params: SqlValue[] = [o.ownerId];
    if (!o.includeDeleted) where.push('deleted_at IS NULL');
    if (o.after) {
      where.push('id > ?');
      params.push(o.after);
    }
    const rows = await this.db.all<{ data: string }>(
      `SELECT data FROM ${table} WHERE ${where.join(' AND ')} ORDER BY id LIMIT ?`,
      [...params, limit + 1],
    );
    return page(
      rows.map((r) => JSON.parse(r.data) as TableRecords[N]),
      limit,
      (r) => r.id,
    );
  }

  async listByOccurred<N extends DatedTableName>(
    table: N,
    o: OccurredListOptions,
  ): Promise<Page<TableRecords[N]>> {
    const limit = o.limit ?? DEFAULT_PAGE_SIZE;
    const where = ['owner_id = ?', 'deleted_at IS NULL'];
    const params: SqlValue[] = [o.ownerId];
    if (o.fromAt) {
      where.push('occurred_at >= ?');
      params.push(o.fromAt);
    }
    if (o.toAt) {
      where.push('occurred_at <= ?');
      params.push(o.toAt);
    }
    if (o.after) {
      const c = parseOccurredCursor(o.after);
      // The bound lets the date index seek to the cursor; the OR alone rescans from the top on
      // every page, which makes reading everything quadratic (EP-037).
      where.push('occurred_at <= ?', '(occurred_at < ? OR (occurred_at = ? AND id < ?))');
      params.push(c.occurredAt, c.occurredAt, c.occurredAt, c.id);
    }
    const rows = await this.db.all<{ data: string }>(
      `SELECT data FROM ${table} WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC, id DESC LIMIT ?`,
      [...params, limit + 1],
    );
    return page(
      rows.map((r) => JSON.parse(r.data) as TableRecords[N]),
      limit,
      occurredCursor,
    );
  }

  async listOccurrences(o: OccurrenceLookup): Promise<TableRecords['recurring_occurrences'][]> {
    const [column, value] = 'ruleId' in o ? ['rule_id', o.ruleId] : ['status', o.status];
    const rows = await this.db.all<{ data: string }>(
      `SELECT data FROM recurring_occurrences WHERE owner_id = ? AND ${column} = ?
       ORDER BY scheduled_date, id`,
      [o.ownerId, value],
    );
    return rows.map((r) => JSON.parse(r.data) as TableRecords['recurring_occurrences']);
  }

  async lastOccurrence(o: {
    ownerId: Uuid;
    ruleId: Uuid;
  }): Promise<TableRecords['recurring_occurrences'] | null> {
    const [row] = await this.db.all<{ data: string }>(
      `SELECT data FROM recurring_occurrences WHERE owner_id = ? AND rule_id = ?
       ORDER BY scheduled_date DESC LIMIT 1`,
      [o.ownerId, o.ruleId],
    );
    return row ? (JSON.parse(row.data) as TableRecords['recurring_occurrences']) : null;
  }

  async listRefundsFor(o: RefundLookup): Promise<TableRecords['refunds'][]> {
    const [column, value] =
      'originalTransactionId' in o
        ? ['original_transaction_id', o.originalTransactionId]
        : 'walletId' in o
          ? ['wallet_id', o.walletId]
          : ["json_extract(data, '$.againstDebtId')", o.againstDebtId];
    const rows = await this.db.all<{ data: string }>(
      `SELECT data FROM refunds WHERE ${column} = ? AND owner_id = ? ORDER BY id`,
      [value, o.ownerId],
    );
    return rows.map((r) => JSON.parse(r.data) as TableRecords['refunds']);
  }

  async listSettlementsFor(o: SettlementLookup): Promise<TableRecords['debt_settlements'][]> {
    const rows = await this.db.all<{ data: string }>(
      'SELECT data FROM debt_settlements WHERE debt_id = ? AND owner_id = ? ORDER BY id',
      [o.debtId, o.ownerId],
    );
    return rows.map((r) => JSON.parse(r.data) as TableRecords['debt_settlements']);
  }

  async listAttachmentsFor(o: AttachmentLookup): Promise<TableRecords['attachments'][]> {
    const rows = await this.db.all<{ data: string }>(
      'SELECT data FROM attachments WHERE subject_id = ? AND owner_id = ? ORDER BY id',
      [o.subjectId, o.ownerId],
    );
    return rows.map((r) => JSON.parse(r.data) as TableRecords['attachments']);
  }

  async listGroupPayments(o: SubjectLookup): Promise<TableRecords['transactions'][]> {
    // Matches the expression of the partial index `transactions_group` (migration 21).
    const rows = await this.db.all<{ data: string }>(
      "SELECT data FROM transactions WHERE json_extract(data, '$.groupId') = ? AND owner_id = ? ORDER BY id",
      [o.subjectId, o.ownerId],
    );
    return rows.map((r) => JSON.parse(r.data) as TableRecords['transactions']);
  }

  async listReceiptsFor(o: SubjectLookup): Promise<TableRecords['receipts'][]> {
    const rows = await this.db.all<{ data: string }>(
      'SELECT data FROM receipts WHERE subject_id = ? AND owner_id = ? ORDER BY id',
      [o.subjectId, o.ownerId],
    );
    return rows.map((r) => JSON.parse(r.data) as TableRecords['receipts']);
  }

  async put<N extends TableName>(
    table: N,
    record: TableRecords[N],
    expectedVersion: number | null,
    options?: PutOptions,
  ): Promise<void> {
    const [row] = await this.db.all<{ data: string }>(`SELECT data FROM ${table} WHERE id = ?`, [
      record.id,
    ]);
    const stored = row ? (JSON.parse(row.data) as TableRecords[N]) : null;
    checkExpectedVersion(table, record.id, stored, expectedVersion);
    await checkNotHeld((key) => this.getMeta(key), table, record, options);
    const valid = recordForWrite(table, record, stored, options);
    const columns: Record<string, SqlValue> = {
      id: valid.id,
      owner_id: valid.ownerId,
      version: valid.version,
      deleted_at: valid.deletedAt,
      ...EXTRA_COLUMNS[table](valid),
      data: JSON.stringify(valid),
    };
    const names = Object.keys(columns);
    await this.db.run(
      `INSERT OR REPLACE INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
      Object.values(columns),
    );
  }

  async appendEntries(entries: readonly LedgerEntry[], options?: AppendOptions): Promise<void> {
    const schema = entrySchemaFor(options);
    for (const entry of entries) {
      const parsed = schema.safeParse(entry);
      if (!parsed.success) {
        throw new StoreError('VALIDATION_ERROR', `invalid ledger entry ${entry.id}`);
      }
      const [exists] = await this.db.all('SELECT 1 FROM ledger_entries WHERE id = ?', [entry.id]);
      if (exists) throw new StoreError('VALIDATION_ERROR', `ledger entry ${entry.id} exists`);
      await this.db.run(
        'INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES (?, ?, ?, ?, ?, ?)',
        [
          entry.id,
          entry.ownerId,
          entry.walletId,
          entry.sourceId,
          entry.occurredAt,
          JSON.stringify(parsed.data),
        ],
      );
      await this.addToDayTotal(parsed.data);
    }
  }

  private async addToDayTotal(entry: LedgerEntry): Promise<void> {
    const [row] = await this.db.all<DayTotalRow>(
      `${DAY_TOTAL_SELECT} WHERE owner_id = ? AND wallet_id = ? AND local_date = ?`,
      [entry.ownerId, entry.walletId, entry.occurredLocalDate],
    );
    await this.putDayTotal(entry.ownerId, addEntryToDayTotal(row ? dayTotalOf(row) : null, entry));
  }

  private async putDayTotal(ownerId: Uuid, total: WalletDayTotal): Promise<void> {
    await this.db.run(
      'INSERT OR REPLACE INTO wallet_day_totals (owner_id, wallet_id, local_date, balance_delta_minor, entry_count) VALUES (?, ?, ?, ?, ?)',
      [ownerId, total.walletId, total.localDate, total.balanceDeltaMinor, total.entryCount],
    );
  }

  async countEntries(ownerId: Uuid): Promise<number> {
    const [row] = await this.db.all<{ n: number }>(
      'SELECT COUNT(*) AS n FROM ledger_entries WHERE owner_id = ?',
      [ownerId],
    );
    return row?.n ?? 0;
  }

  async listWalletDayTotals(ownerId: Uuid): Promise<WalletDayTotal[]> {
    const rows = await this.db.all<DayTotalRow>(`${DAY_TOTAL_SELECT} WHERE owner_id = ?`, [
      ownerId,
    ]);
    return rows.map(dayTotalOf);
  }

  async replaceWalletDayTotals(ownerId: Uuid, totals: readonly WalletDayTotal[]): Promise<void> {
    await this.db.run('DELETE FROM wallet_day_totals WHERE owner_id = ?', [ownerId]);
    for (const total of totals) await this.putDayTotal(ownerId, total);
  }

  async listEntries(o: EntryListOptions): Promise<Page<LedgerEntry>> {
    const limit = o.limit ?? DEFAULT_PAGE_SIZE;
    const where = ['owner_id = ?'];
    const params: SqlValue[] = [o.ownerId];
    if (o.walletId) {
      where.push('wallet_id = ?');
      params.push(o.walletId);
    }
    if (o.sourceId) {
      where.push('source_id = ?');
      params.push(o.sourceId);
    }
    if (o.after) {
      where.push('seq > ?');
      params.push(Number(o.after));
    }
    const rows = await this.db.all<{ seq: number; data: string }>(
      `SELECT seq, data FROM ledger_entries WHERE ${where.join(' AND ')} ORDER BY seq LIMIT ?`,
      [...params, limit + 1],
    );
    const result = page(rows, limit, (r) => String(r.seq));
    return { items: result.items.map((r) => JSON.parse(r.data) as LedgerEntry), next: result.next };
  }

  async appendRevisions(
    revisions: readonly RecordRevision[],
    options?: AppendOptions,
  ): Promise<void> {
    for (const revision of revisions) {
      const valid = validatedRevision(revision, options);
      await this.db.run(
        'INSERT INTO record_revisions (id, owner_id, record_id, data) VALUES (?, ?, ?, ?)',
        [valid.id, valid.ownerId, valid.recordId, JSON.stringify(valid)],
      );
    }
  }

  async listRevisions(o: RevisionListOptions): Promise<RecordRevision[]> {
    const rows = await this.db.all<{ data: string }>(
      'SELECT data FROM record_revisions WHERE record_id = ? AND owner_id = ? ORDER BY seq',
      [o.recordId, o.ownerId],
    );
    return rows.map((r) => JSON.parse(r.data) as RecordRevision);
  }

  async listLinks(o: LinkListOptions): Promise<RecordLink[]> {
    const [column, id] =
      'sourceId' in o.by ? ['source_id', o.by.sourceId] : ['target_id', o.by.targetId];
    const live = o.includeDeleted ? '' : ' AND deleted_at IS NULL';
    const rows = await this.db.all<{ data: string }>(
      `SELECT data FROM record_links WHERE ${column} = ? AND owner_id = ?${live} ORDER BY id`,
      [id, o.ownerId],
    );
    return rows.map((r) => JSON.parse(r.data) as RecordLink);
  }

  async getCommand(key: string): Promise<StoredCommand | null> {
    const [row] = await this.db.all<{ data: string }>(
      'SELECT data FROM processed_commands WHERE key = ?',
      [key],
    );
    return row ? (JSON.parse(row.data) as StoredCommand) : null;
  }

  async putCommand(command: StoredCommand): Promise<void> {
    await this.db.run('INSERT INTO processed_commands (key, data) VALUES (?, ?)', [
      command.key,
      JSON.stringify(command),
    ]);
  }

  async getMeta(key: string): Promise<string | null> {
    const [row] = await this.db.all<{ value: string }>('SELECT value FROM meta WHERE key = ?', [
      key,
    ]);
    return row?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.db.run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, value]);
  }

  async listSyncItems(kind: SyncItemKind, limit?: number): Promise<SyncItem[]> {
    const rows = await this.db.all<{ key: string; data: string }>(
      `SELECT key, data FROM sync_items WHERE kind = ? ORDER BY key${limit === undefined ? '' : ' LIMIT ?'}`,
      limit === undefined ? [kind] : [kind, limit],
    );
    return rows.map((r) => ({ kind, key: r.key, data: JSON.parse(r.data) as unknown }));
  }

  async getSyncItem(kind: SyncItemKind, key: string): Promise<SyncItem | null> {
    const [row] = await this.db.all<{ data: string }>(
      'SELECT data FROM sync_items WHERE kind = ? AND key = ?',
      [kind, key],
    );
    return row ? { kind, key, data: JSON.parse(row.data) as unknown } : null;
  }

  async putSyncItem(kind: SyncItemKind, key: string, data: unknown): Promise<void> {
    if (data === null) {
      await this.db.run('DELETE FROM sync_items WHERE kind = ? AND key = ?', [kind, key]);
      return;
    }
    await this.db.run('INSERT OR REPLACE INTO sync_items (kind, key, data) VALUES (?, ?, ?)', [
      kind,
      key,
      JSON.stringify(data),
    ]);
  }

  async clearSyncItems(kind: SyncItemKind): Promise<void> {
    await this.db.run('DELETE FROM sync_items WHERE kind = ?', [kind]);
  }
}

/** The append-only triggers, dropped and re-created inside a restore's transaction only. */
const IMMUTABLE_TRIGGERS = `
CREATE TRIGGER ledger_entries_no_update BEFORE UPDATE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger entries are immutable'); END;
CREATE TRIGGER ledger_entries_no_delete BEFORE DELETE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger entries are immutable'); END;
CREATE TRIGGER record_revisions_no_update BEFORE UPDATE ON record_revisions
BEGIN SELECT RAISE(ABORT, 'record revisions are immutable'); END;
CREATE TRIGGER record_revisions_no_delete BEFORE DELETE ON record_revisions
BEGIN SELECT RAISE(ABORT, 'record revisions are immutable'); END;`;

const parseRows = async <T>(db: SqlDriver, sql: string): Promise<T[]> =>
  (await db.all<{ data: string }>(sql)).map((r) => JSON.parse(r.data) as T);

class SqliteStore implements LocalStore {
  readonly kind = 'sqlite';
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly db: SqlDriver) {}

  /** Transactions run one at a time on the single (keyed) connection. */
  transaction<T>(work: (tx: StoreTx) => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      await this.db.exec('BEGIN IMMEDIATE');
      try {
        const result = await work(new SqliteTx(this.db));
        await this.db.exec('COMMIT');
        return result;
      } catch (error) {
        await this.db.exec('ROLLBACK');
        throw error;
      }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Raw rows, so fields a newer app added are kept in the copy. */
  snapshot(): Promise<StoreSnapshot> {
    return this.transaction(async () => {
      const records = {} as Record<TableName, unknown[]>;
      for (const table of TABLE_NAMES) {
        records[table] = await parseRows(this.db, `SELECT data FROM ${table} ORDER BY id`);
      }
      const meta = await this.db.all<{ key: string; value: string }>(
        'SELECT key, value FROM meta ORDER BY key',
      );
      return {
        records: records as StoreSnapshot['records'],
        entries: await parseRows(this.db, 'SELECT data FROM ledger_entries ORDER BY seq'),
        revisions: await parseRows(this.db, 'SELECT data FROM record_revisions ORDER BY seq'),
        commands: await parseRows(this.db, 'SELECT data FROM processed_commands ORDER BY key'),
        meta: snapshotMeta(meta),
      };
    });
  }

  replaceAll(snapshot: StoreSnapshot): Promise<void> {
    return this.transaction(async (tx) => {
      // DDL is transactional in SQLite: a rollback also restores the triggers.
      const previous = await tx.getMeta('ledger.revision');
      await this.db.exec(`
DROP TRIGGER ledger_entries_no_update; DROP TRIGGER ledger_entries_no_delete;
DROP TRIGGER record_revisions_no_update; DROP TRIGGER record_revisions_no_delete;
${TABLE_NAMES.map((t) => `DELETE FROM ${t};`).join('\n')}
DELETE FROM ledger_entries; DELETE FROM record_revisions; DELETE FROM wallet_day_totals;
DELETE FROM processed_commands; DELETE FROM meta; DELETE FROM sync_items;
${IMMUTABLE_TRIGGERS}`);
      await writeSnapshot(tx, snapshot, previous);
    });
  }

  async close(): Promise<void> {
    await this.queue;
    await this.db.close();
  }
}

/** Opens a store on a driver, applying pending schema migrations first. */
export async function openSqliteStore(
  driver: SqlDriver,
  migrations: readonly SqlMigration[] = SQLITE_MIGRATIONS,
): Promise<LocalStore> {
  try {
    await migrate(driver, migrations);
  } catch (error) {
    await driver.close();
    throw error;
  }
  return new SqliteStore(driver);
}
