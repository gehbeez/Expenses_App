import {
  HELD_IDS_META,
  parseHeldIds,
  RECORD_SCHEMAS,
  splitKnownFields,
  type DebtScheduleItem,
  type DebtScheduleVersion,
  LedgerEntrySchema,
  StoredLedgerEntrySchema,
  KNOWN_SCHEMA_VERSIONS,
  RecordRevisionSchema,
  type Attachment,
  type Goal,
  type GoalEntry,
  type Tag,
  type Event,
  type DashboardPreferences,
  type ProfileSettings,
  type MemberBudget,
  type PaymentCard,
  type WalletDetails,
  type Household,
  type Receipt,
  type Merchant,
  type Product,
  type TransactionGroup,
  type Asset,
  type AssetEvent,
  type Holding,
  type HoldingPrice,
  type HoldingTrade,
  type AssetOwnership,
  type AssetValuation,
  type Category,
  type Debt,
  type DebtSettlement,
  type Person,
  type ErrorCode,
  type LedgerCommand,
  type LedgerEntry,
  type Movement,
  type Refund,
  type Budget,
  type ExchangeRate,
  type Profile,
  type RecordLink,
  type RecordRevision,
  type RecurringOccurrence,
  type RecurringRule,
  type RecurringRuleVersion,
  type Template,
  type Transaction,
  type Transfer,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import type { ProcessedCommand, WalletDayTotal } from '@expense-planner/domain';

/** Mutable record tables. Ledger entries and processed commands have their own methods. */
export interface TableRecords {
  profile: Profile;
  wallets: Wallet;
  categories: Category;
  transactions: Transaction;
  transfers: Transfer;
  templates: Template;
  budgets: Budget;
  movements: Movement;
  refunds: Refund;
  record_links: RecordLink;
  recurring_rules: RecurringRule;
  recurring_rule_versions: RecurringRuleVersion;
  recurring_occurrences: RecurringOccurrence;
  exchange_rates: ExchangeRate;
  people: Person;
  debts: Debt;
  debt_settlements: DebtSettlement;
  /** EP-094: bill photos, device only (ADR-042); never synced. */
  attachments: Attachment;
  /** EP-095: savings goals and amounts set aside for them (ADR-041). */
  goals: Goal;
  goal_entries: GoalEntry;
  /** EP-039: tags and events (ADR-045). */
  tags: Tag;
  events: Event;
  /** EP-053: Home preferences per form factor (Batch 8, D4). */
  dashboard_preferences: DashboardPreferences;
  /** EP-103: the profile settings that sync, one record per profile (D8). */
  profile_settings: ProfileSettings;
  /** EP-038 PR B: repayment schedule versions and their items (ADR-021, ADR-030). */
  debt_schedule_versions: DebtScheduleVersion;
  debt_schedule_items: DebtScheduleItem;
  /** EP-040 and EP-041: member budgets and payment cards (Batch 11, D6, D12). */
  member_budgets: MemberBudget;
  payment_cards: PaymentCard;
  wallet_details: WalletDetails;
  household: Household;
  /** EP-017: purchases paid from several wallets and receipts (ADR-022, ADR-052). */
  transaction_groups: TransactionGroup;
  receipts: Receipt;
  /** EP-045: merchants and products (ADR-053). */
  merchants: Merchant;
  products: Product;
  /** EP-042 part 1: assets, valuations and ownership changes (ADR-019, ADR-023). */
  assets: Asset;
  asset_valuations: AssetValuation;
  asset_ownership: AssetOwnership;
  asset_events: AssetEvent;
  /** EP-043: gold holdings, their trades and manual prices (ADR-031). */
  holdings: Holding;
  holding_trades: HoldingTrade;
  holding_prices: HoldingPrice;
}

export type TableName = keyof TableRecords;

export const TABLE_NAMES = [
  'profile',
  'wallets',
  'categories',
  'transactions',
  'transfers',
  'templates',
  'budgets',
  'movements',
  'refunds',
  'record_links',
  'recurring_rules',
  'recurring_rule_versions',
  'recurring_occurrences',
  'exchange_rates',
  'people',
  'debts',
  'debt_settlements',
  'attachments',
  'goals',
  'goal_entries',
  'tags',
  'events',
  'dashboard_preferences',
  'profile_settings',
  'debt_schedule_versions',
  'debt_schedule_items',
  'member_budgets',
  'payment_cards',
  'wallet_details',
  'household',
  'transaction_groups',
  'receipts',
  'merchants',
  'products',
  'assets',
  'asset_valuations',
  'asset_ownership',
  'asset_events',
  'holdings',
  'holding_trades',
  'holding_prices',
] as const satisfies readonly TableName[];

/** Every write is validated against its contract schema before it reaches storage. */
export const TABLE_SCHEMAS = RECORD_SCHEMAS;

export interface Page<T> {
  items: T[];
  /** Pass as `after` to read the next page; null when there are no more items. */
  next: string | null;
}

export interface ListOptions {
  ownerId: Uuid;
  /** Tombstoned records are hidden unless asked for. */
  includeDeleted?: boolean;
  after?: string | null;
  limit?: number;
}

export interface EntryListOptions {
  ownerId: Uuid;
  walletId?: Uuid;
  sourceId?: Uuid;
  after?: string | null;
  limit?: number;
}

export interface RevisionListOptions {
  ownerId: Uuid;
  recordId: Uuid;
}

/** A link lookup by one end, through its index. Tombstones are hidden unless asked for. */
export interface LinkListOptions {
  ownerId: Uuid;
  by: { sourceId: Uuid } | { targetId: Uuid };
  includeDeleted?: boolean;
}

/** Tables of dated financial records (ADR-005 occurrence fields). */
export type DatedTableName = 'transactions' | 'transfers' | 'refunds';

export interface OccurredListOptions extends OccurredRange {
  ownerId: Uuid;
}

export type RefundLookup =
  | { ownerId: Uuid; originalTransactionId: Uuid }
  | { ownerId: Uuid; walletId: Uuid }
  /** ADR-048 and ADR-049: refunds that name a debt. Not indexed; a debt has few. */
  | { ownerId: Uuid; againstDebtId: Uuid };

/** Payments of one debt (EP-016). */
export interface SettlementLookup {
  ownerId: Uuid;
  debtId: Uuid;
}

/** EP-017: payments of one purchase, or receipts of one expense or purchase. */
export interface SubjectLookup {
  ownerId: Uuid;
  subjectId: Uuid;
}

/** Photos of one record (EP-094). */
export interface AttachmentLookup {
  ownerId: Uuid;
  subjectId: Uuid;
}

export interface OccurredRange {
  /** Inclusive bounds on `occurredAt` (UTC ISO strings); null or absent = open. */
  fromAt?: string | null;
  toAt?: string | null;
  /** `next` of a previous page: only records strictly after it in this order. */
  after?: string | null;
  limit?: number;
}

/** Cursor of `listByOccurred`: the last record's time and id. */
export function occurredCursor(record: { occurredAt: string; id: string }): string {
  return `${record.occurredAt}|${record.id}`;
}

export function parseOccurredCursor(cursor: string): { occurredAt: string; id: string } {
  const [occurredAt, id, extra] = cursor.split('|');
  if (!occurredAt || !id || extra !== undefined) {
    throw new StoreError('VALIDATION_ERROR', `invalid cursor ${cursor}`);
  }
  return { occurredAt, id };
}

/** Occurrences of one rule, or the owner's occurrences in one status, by index. */
export type OccurrenceLookup =
  { ownerId: Uuid; ruleId: Uuid } | { ownerId: Uuid; status: RecurringOccurrence['status'] };

export interface StoredCommand extends ProcessedCommand {
  key: string;
}

export interface PutOptions {
  /**
   * A record received from the cloud or a backup, or written by the sync engine from one
   * (ADR-051): the fields this app knows must pass its schema, and top-level fields a newer app
   * added are kept as they are. Local writes stay strict.
   */
  received?: boolean;
}

export interface AppendOptions {
  /**
   * Entries pulled from the cloud (EP-021, D9): a type or field this app does not know is kept,
   * as in a stored entry (ADR-018), so balances still count it. Local writes stay strict.
   */
  pulled?: boolean;
}

/**
 * The schema an entry is appended with. A pulled entry is typed as an entry, as stored entries
 * already are when read (ADR-018): readers handle an unknown type.
 */
export function entrySchemaFor(options?: AppendOptions): {
  safeParse(value: unknown): { success: true; data: LedgerEntry } | { success: false };
} {
  return (options?.pulled ? StoredLedgerEntrySchema : LedgerEntrySchema) as never;
}

/** Operations available inside one atomic transaction. */
export interface StoreTx {
  get<N extends TableName>(table: N, id: Uuid): Promise<TableRecords[N] | null>;
  /** Stable order by id (UUID v7, so roughly creation order), paged by cursor. */
  list<N extends TableName>(table: N, options: ListOptions): Promise<Page<TableRecords[N]>>;
  /**
   * Dated records newest first: `occurredAt` descending, then id descending (a stable
   * order). Tombstoned records are hidden. Paged by `occurredCursor` (EP-011).
   */
  listByOccurred<N extends DatedTableName>(
    table: N,
    options: OccurredListOptions,
  ): Promise<Page<TableRecords[N]>>;
  /** Refunds of one expense, one wallet or one debt, voided ones included, in id order. */
  listRefundsFor(options: RefundLookup): Promise<TableRecords['refunds'][]>;
  /** Payments of one debt by index, voided ones included, in id order (EP-016). */
  listSettlementsFor(options: SettlementLookup): Promise<TableRecords['debt_settlements'][]>;
  /** Photos of one record by index, tombstoned ones included, in id order (EP-094). */
  listAttachmentsFor(options: AttachmentLookup): Promise<TableRecords['attachments'][]>;
  /** EP-017: payments of one purchase by index, voided ones included, in id order. */
  listGroupPayments(options: SubjectLookup): Promise<TableRecords['transactions'][]>;
  /** EP-017: receipts of one expense or purchase by index, tombstoned ones included, in id order. */
  listReceiptsFor(options: SubjectLookup): Promise<TableRecords['receipts'][]>;
  /**
   * Inserts or replaces a record. `expectedVersion` null means the record must not exist;
   * a number must equal the stored version, otherwise VERSION_CONFLICT.
   */
  put<N extends TableName>(
    table: N,
    record: TableRecords[N],
    expectedVersion: number | null,
    options?: PutOptions,
  ): Promise<void>;
  /** Append-only: an existing entry id is rejected. Entries are never updated or deleted. */
  appendEntries(entries: readonly LedgerEntry[], options?: AppendOptions): Promise<void>;
  /** In append order, paged by cursor. */
  listEntries(options: EntryListOptions): Promise<Page<LedgerEntry>>;
  /** The owner's number of ledger entries. */
  countEntries(ownerId: Uuid): Promise<number>;
  /** The stored daily totals (ADR-037). Read them with `readWalletDayTotals`, which checks them. */
  listWalletDayTotals(ownerId: Uuid): Promise<WalletDayTotal[]>;
  /** Replaces all the owner's daily totals (ADR-037), to rebuild them from the ledger. */
  replaceWalletDayTotals(ownerId: Uuid, totals: readonly WalletDayTotal[]): Promise<void>;
  /** Append-only, like ledger entries: never updated or deleted (OD-40). */
  appendRevisions(revisions: readonly RecordRevision[], options?: AppendOptions): Promise<void>;
  /** A record's revisions, oldest first. */
  listRevisions(options: RevisionListOptions): Promise<RecordRevision[]>;
  /** In id order. */
  listLinks(options: LinkListOptions): Promise<RecordLink[]>;
  /** Occurrences by rule or by status, in scheduled date order, then id. */
  listOccurrences(options: OccurrenceLookup): Promise<RecurringOccurrence[]>;
  /** The rule's occurrence with the latest scheduled date, or null. */
  lastOccurrence(options: { ownerId: Uuid; ruleId: Uuid }): Promise<RecurringOccurrence | null>;
  /**
   * Set only by the sync recorder (EP-021): the ledger command this transaction commits and the
   * ids it took, so the server can replay it (D2). Other stores leave it out.
   */
  noteCommand?(command: LedgerCommand, ids: readonly Uuid[]): void;
  getCommand(key: string): Promise<StoredCommand | null>;
  putCommand(command: StoredCommand): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
  /**
   * Device-only sync state (EP-021): the outbox, parked conflicts and held rows, by kind, in key
   * order. Never in a snapshot; a restore removes them.
   */
  listSyncItems(kind: SyncItemKind, limit?: number): Promise<SyncItem[]>;
  getSyncItem(kind: SyncItemKind, key: string): Promise<SyncItem | null>;
  /** Writes an item, or removes it when `data` is null. */
  putSyncItem(kind: SyncItemKind, key: string, data: unknown): Promise<void>;
  clearSyncItems(kind: SyncItemKind): Promise<void>;
}

/**
 * `outbox`: changes waiting to be pushed, keyed by a zero-padded sequence. `conflict`: a server
 * version kept aside instead of overwriting a local change (D5). `holding`: pulled rows of a
 * table this app does not know or cannot read yet (ADR-018, D9).
 */
export type SyncItemKind = 'outbox' | 'conflict' | 'holding';

export const SYNC_ITEM_KINDS = [
  'outbox',
  'conflict',
  'holding',
] as const satisfies readonly SyncItemKind[];

export interface SyncItem {
  kind: SyncItemKind;
  key: string;
  data: unknown;
}

/**
 * Every stored row of one profile database, for an encrypted backup (EP-028). Daily totals are
 * left out: they are derived from the ledger and rebuilt when the entries are written back.
 */
export interface StoreSnapshot {
  records: { [N in TableName]: TableRecords[N][] };
  /** Ledger entries and revisions in append order. */
  entries: LedgerEntry[];
  revisions: RecordRevision[];
  commands: StoredCommand[];
  meta: Record<string, string>;
}

/** One local database for one local profile (DECISIONS.md, EP-005). */
export interface LocalStore {
  readonly kind: 'sqlite' | 'indexeddb';
  /** Runs `work` atomically: everything is written, or nothing if it throws. */
  transaction<T>(work: (tx: StoreTx) => Promise<T>): Promise<T>;
  /** Reads every stored row in one transaction (EP-028). */
  snapshot(): Promise<StoreSnapshot>;
  /**
   * Replaces everything stored with a snapshot, in one transaction (EP-028, D6: never a merge).
   * Each row passes the same checks as a normal write; if any fails, or the app stops midway,
   * nothing changes. The only place ledger entries and revisions are ever removed.
   */
  replaceAll(snapshot: StoreSnapshot): Promise<void>;
  close(): Promise<void>;
}

export const DEFAULT_PAGE_SIZE = 100;

export class StoreError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

/** Parses a revision before it is appended; rejects invalid data before any write. */
export function validatedRevision(
  revision: RecordRevision,
  options?: AppendOptions,
): RecordRevision {
  // ADR-051: a pulled revision keeps the fields a newer app added; local ones stay strict.
  const known: Record<string, unknown> = {};
  const unknown: Record<string, unknown> = {};
  const fields = new Set(Object.keys(RecordRevisionSchema.shape));
  for (const [field, value] of Object.entries(revision)) {
    (options?.pulled === true && !fields.has(field) ? unknown : known)[field] = value;
  }
  const parsed = RecordRevisionSchema.safeParse(known);
  if (!parsed.success) {
    throw new StoreError('VALIDATION_ERROR', `invalid record revision ${revision.id}`);
  }
  return { ...parsed.data, ...unknown };
}

/** Parses a record with its contract schema; rejects invalid data before any write. */
export function validated<N extends TableName>(table: N, record: unknown): TableRecords[N] {
  const result = TABLE_SCHEMAS[table].safeParse(record);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new StoreError(
      'VALIDATION_ERROR',
      `invalid ${table} record: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim(),
    );
  }
  return result.data as TableRecords[N];
}

function schemaFields(table: TableName): ReadonlySet<string> {
  return new Set(Object.keys(TABLE_SCHEMAS[table].shape));
}

/**
 * Shared write rule for adapters (ADR-018). Fields a newer app added survive: they are carried
 * over from the stored record, and any other unknown field is still rejected. A stored record
 * this app cannot understand (a newer `schemaVersion`, or a value it does not know) is
 * read-only: the write fails with UPGRADE_REQUIRED and nothing changes.
 */
export function recordForWrite<N extends TableName>(
  table: N,
  record: TableRecords[N],
  stored: TableRecords[N] | null,
  options?: PutOptions,
): TableRecords[N] {
  if (options?.received === true) {
    // ADR-051: the received copy is the whole record; what this app knows must still be valid.
    if (record.schemaVersion > KNOWN_SCHEMA_VERSIONS[table]) {
      throw new StoreError(
        'UPGRADE_REQUIRED',
        `${table} ${record.id} was written by a newer version of the app`,
      );
    }
    const parts = splitKnownFields(table, record);
    return { ...validated(table, parts.known), ...parts.unknown };
  }
  const known = schemaFields(table);
  const carried: Record<string, unknown> = {};
  const storedKnown: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(stored ?? {})) {
    (known.has(field) ? storedKnown : carried)[field] = value;
  }
  const newest = KNOWN_SCHEMA_VERSIONS[table];
  if (
    record.schemaVersion > newest ||
    (stored !== null &&
      (stored.schemaVersion > newest || !TABLE_SCHEMAS[table].safeParse(storedKnown).success))
  ) {
    throw new StoreError(
      'UPGRADE_REQUIRED',
      `${table} ${record.id} was written by a newer version of the app`,
    );
  }
  const incoming: Record<string, unknown> = { ...record };
  for (const field of Object.keys(carried)) delete incoming[field];
  return { ...validated(table, incoming), ...carried };
}

/**
 * Fields that tie a record to the record it belongs to or changes. A write naming a record this
 * app holds for a newer version is refused with it (ADR-051): a newer app's copy is not changed
 * through a payment, refund, link, schedule, card or other record that depends on it.
 */
const PARENT_FIELDS: Partial<Record<TableName, readonly string[]>> = {
  transactions: ['transferId', 'settlementId', 'financedByDebtId', 'groupId'],
  refunds: ['originalTransactionId', 'againstDebtId'],
  debt_settlements: ['debtId'],
  record_links: ['sourceId', 'targetId'],
  recurring_rule_versions: ['ruleId'],
  recurring_occurrences: ['ruleId'],
  goal_entries: ['goalId'],
  debt_schedule_versions: ['debtId'],
  debt_schedule_items: ['debtId'],
  wallet_details: ['walletId'],
  payment_cards: ['walletId'],
  member_budgets: ['personId'],
  household: ['selfPersonId'],
  attachments: ['subjectId'],
  receipts: ['transactionId', 'groupId', 'merchantId'],
  asset_valuations: ['assetId'],
  asset_ownership: ['assetId'],
  asset_events: ['assetId'],
  holding_trades: ['holdingId'],
};

/**
 * Shared put rule for adapters (ADR-051): a local write to a record held for a newer version, or
 * to one that depends on it, fails with UPGRADE_REQUIRED before anything is written. Writes from
 * sync and restores (`received`) are the newer copies themselves and pass.
 */
export async function checkNotHeld(
  getMeta: (key: string) => Promise<string | null>,
  table: TableName,
  record: { id: Uuid },
  options?: PutOptions,
): Promise<void> {
  if (options?.received === true) return;
  const held = parseHeldIds(await getMeta(HELD_IDS_META));
  if (held.size === 0) return;
  const named = [record.id];
  for (const field of PARENT_FIELDS[table] ?? []) {
    const value = (record as unknown as Record<string, unknown>)[field];
    if (typeof value === 'string') named.push(value);
  }
  if (named.some((id) => held.has(id))) {
    throw new StoreError(
      'UPGRADE_REQUIRED',
      `${table} ${record.id}: a newer version of the app changed this record`,
    );
  }
}

/** Shared put rule for adapters: compares the stored version with the expected one. */
export function checkExpectedVersion(
  table: TableName,
  id: Uuid,
  stored: { version: number } | null,
  expectedVersion: number | null,
): void {
  if (expectedVersion === null && stored !== null) {
    throw new StoreError('VERSION_CONFLICT', `${table} ${id} already exists`);
  }
  if (expectedVersion !== null && stored?.version !== expectedVersion) {
    throw new StoreError(
      'VERSION_CONFLICT',
      `${table} ${id}: expected version ${expectedVersion}, found ${stored?.version ?? 'none'}`,
    );
  }
}

/** Reads every page of a table for one owner, including tombstoned records. */
export async function readAll<N extends TableName>(
  tx: StoreTx,
  table: N,
  ownerId: Uuid,
): Promise<TableRecords[N][]> {
  const all: TableRecords[N][] = [];
  let after: string | null = null;
  do {
    const page: Page<TableRecords[N]> = await tx.list(table, {
      ownerId,
      includeDeleted: true,
      after,
      limit: 500,
    });
    all.push(...page.items);
    after = page.next;
  } while (after !== null);
  return all;
}

/**
 * Meta keys that belong to this device only: the cloud link and sign-in session (EP-020, E5).
 * Snapshots leave them out, so no backup holds them, and a restore never writes them.
 */
export const DEVICE_ONLY_META_PREFIX = 'cloud.';

/** Meta rows a snapshot may carry, sorted by key (both adapters). */
export function snapshotMeta(
  rows: readonly { key: string; value: string }[],
): Record<string, string> {
  return Object.fromEntries(
    rows.filter((m) => !m.key.startsWith(DEVICE_ONLY_META_PREFIX)).map((m) => [m.key, m.value]),
  );
}

/** Meta key that every save bumps (ledgerStore.ts); duplicated here to avoid an import cycle. */
const LEDGER_REVISION_KEY = 'ledger.revision';

/**
 * Writes a snapshot into a store emptied in the same transaction, through the ordinary checked
 * writes (shared by both adapters). The ledger revision ends above both the old and the
 * restored value, so an open tab or cached ledger sees the change and reloads.
 */
export async function writeSnapshot(
  tx: StoreTx,
  snapshot: StoreSnapshot,
  previousRevision: string | null,
): Promise<void> {
  // ADR-051: a backup from a newer app may carry fields this one does not know; they are kept.
  for (const table of TABLE_NAMES) {
    for (const record of snapshot.records[table]) {
      await tx.put(table, record, null, { received: true });
    }
  }
  await tx.appendEntries(snapshot.entries, { pulled: true });
  await tx.appendRevisions(snapshot.revisions, { pulled: true });
  for (const command of snapshot.commands) await tx.putCommand(command);
  for (const [key, value] of Object.entries(snapshot.meta)) {
    if (!key.startsWith(DEVICE_ONLY_META_PREFIX)) await tx.setMeta(key, value);
  }
  const revision = Math.max(
    Number(previousRevision ?? '0') || 0,
    Number(snapshot.meta[LEDGER_REVISION_KEY] ?? '0') || 0,
  );
  await tx.setMeta(LEDGER_REVISION_KEY, String(revision + 1));
}
