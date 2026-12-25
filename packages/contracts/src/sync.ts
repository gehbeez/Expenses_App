// Sync messages between a device and the `sync-push` function (EP-021, ADR-007).
// Format notes: docs/architecture/sync-protocol.md.
import { z } from 'zod';
import { LedgerEntryTypeSchema, LedgerSourceTypeSchema } from './entities/ledgerEntry.ts';
import { LedgerCommandSchema } from './ledgerCommands.ts';
import { UuidSchema, type Uuid } from './primitives.ts';
import type { LedgerEntry } from './entities/ledgerEntry.ts';

/** Local table names with a cloud table, in the order a baseline uploads them (EP-019). */
export const SYNC_TABLES = [
  'profile',
  'wallets',
  'categories',
  'exchange_rates',
  'people',
  'templates',
  'budgets',
  'recurring_rules',
  'recurring_rule_versions',
  // EP-017: a purchase paid from several wallets, before the payments that name it (ADR-022).
  'transaction_groups',
  // EP-042: an asset, before the movements that name it as their subject (ADR-019).
  'assets',
  // EP-043: a holding, before its trades and the movements that name it (ADR-031).
  'holdings',
  'holding_trades',
  'transactions',
  'transfers',
  'movements',
  'refunds',
  'debts',
  'debt_settlements',
  'recurring_occurrences',
  // EP-039: settings-class records (ADR-045), before the links that name them.
  'tags',
  'events',
  // EP-045: settings-class (ADR-053), before the links and receipts that name them.
  'merchants',
  'products',
  // EP-041: cards are settings-class (ADR-032), before the `paidWith` links that name them.
  'payment_cards',
  // EP-041: a wallet's bank details and terms, one record per wallet (option A), after wallets.
  'wallet_details',
  'record_links',
  // EP-095: settings-class records (ADR-041); never financial.
  'goals',
  'goal_entries',
  // EP-042: valuations and ownership changes post nothing (ADR-023, Q2); after their assets.
  'asset_valuations',
  'asset_ownership',
  // EP-042 part 2: damage records post nothing (ADR-029); after their assets.
  'asset_events',
  // EP-043: manual gold prices post nothing (ADR-031).
  'holding_prices',
  // EP-053: settings-class; on a clash the newer change wins (Batch 8, D5).
  'dashboard_preferences',
  // EP-103: profile settings, settings-class; on a clash the newer change wins (D8).
  'profile_settings',
  // EP-038 PR B: schedules plan only and never post; after their debts.
  'debt_schedule_versions',
  'debt_schedule_items',
  // EP-040: member budgets are settings-class (ADR-028), after the people they name.
  'member_budgets',
  // EP-040: which person is "This is me" (option A), after the people it names.
  'household',
  // EP-017: receipts post nothing (ADR-052), after the expenses and purchases they describe.
  'receipts',
] as const;

export type SyncTable = (typeof SYNC_TABLES)[number];

/** Cloud table of each local table: only the profile's name differs. */
export function cloudTableOf(table: SyncTable): string {
  return table === 'profile' ? 'profiles' : table;
}

/** Local table of a cloud table, or null for a table this app does not know (ADR-018). */
export function localTableOf(cloudTable: string): SyncTable | null {
  if (cloudTable === 'profiles') return 'profile';
  return (SYNC_TABLES as readonly string[]).includes(cloudTable) && cloudTable !== 'profile'
    ? (cloudTable as SyncTable)
    : null;
}

/**
 * Tables whose rows only a ledger command writes (ADR-007): the server replays the command, or,
 * for history uploaded at linking, checks each record against its entries (D2).
 */
export const FINANCIAL_TABLES = [
  'transactions',
  'transfers',
  'movements',
  'refunds',
  'debts',
  'debt_settlements',
  // EP-017: a purchase's group, written only with its payments by the group commands.
  'transaction_groups',
  // EP-042: an asset, written only with its cash by the asset commands.
  'assets',
  // EP-043: a holding and its trades, written only with their cash by the holding commands.
  'holdings',
  'holding_trades',
] as const;

export function isFinancialTable(table: SyncTable): boolean {
  return (FINANCIAL_TABLES as readonly string[]).includes(table);
}

/** One record written by a change, with the version it was based on (null: a new record). */
export const SyncRecordSchema = z.strictObject({
  table: z.enum(SYNC_TABLES),
  baseVersion: z.number().int().min(0).nullable(),
  record: z.looseObject({ id: UuidSchema, version: z.number().int().min(0) }),
});

export type SyncRecord = z.infer<typeof SyncRecordSchema>;

/** A processed command as a device stores it: fingerprint and outcome, no command body. */
export const SyncProcessedSchema = z.looseObject({
  key: z.string().min(1).max(200),
  fingerprint: z.string(),
  outcome: z.looseObject({ ok: z.literal(true) }),
});

/**
 * Everything one local transaction wrote (`change`), or one page of the history that existed
 * at linking (`baseline`). Records, entries and revisions are sent as stored. A change made by a
 * ledger command carries the command and the ids it used, so the server can replay it.
 */
export const ChangeSetSchema = z.strictObject({
  /** Idempotency key: the command's key, or `change:<uuid>` for a change without one. */
  key: z.string().min(1).max(200),
  kind: z.enum(['change', 'baseline']),
  command: LedgerCommandSchema.nullable(),
  /** Ids the command took from its generator, in order (ADR-027 derives them for postings). */
  ids: z.array(UuidSchema).max(1000),
  records: z.array(SyncRecordSchema).max(1000),
  entries: z.array(z.looseObject({ id: UuidSchema })).max(5000),
  revisions: z.array(z.looseObject({ id: UuidSchema })).max(1000),
  /** Baseline only: the device's processed commands, kept for idempotency. */
  processed: z.array(SyncProcessedSchema).max(1000),
});

export type ChangeSet = z.infer<typeof ChangeSetSchema>;

export const PushRequestSchema = z.strictObject({
  dataFormat: z.number().int().min(1),
  /** The device's local profile id; every record must belong to it. */
  profileId: UuidSchema,
  changes: z.array(ChangeSetSchema).min(1).max(50),
});

export type PushRequest = z.infer<typeof PushRequestSchema>;

/** Why a change was not applied. Codes outside ERROR_CODES are sync-only (EP-021). */
export const SYNC_REJECTIONS = [
  /** A record moved on since the change was made (ADR-007): kept for review (EP-022). */
  'VERSION_CONFLICT',
  /** The server's replay of the command gave a different result: nothing is written. */
  'POSTING_MISMATCH',
  /** The command was rejected by the ledger rules on the server's data (e.g. an over-refund). */
  'REJECTED',
  /** A record id already belongs to another account (the same backup on two accounts). */
  'ID_TAKEN',
  /** The account already holds another active profile (EP-020, case A race). */
  'ACCOUNT_HAS_PROFILE',
  /** Malformed change, or a record of another profile. */
  'VALIDATION_ERROR',
] as const;

export type SyncRejection = (typeof SYNC_REJECTIONS)[number];

export const ChangeResultSchema = z.discriminatedUnion('status', [
  z.strictObject({ key: z.string(), status: z.literal('applied') }),
  /** Already applied with the same content (IDEMPOTENCY_REPLAY): nothing was written. */
  z.strictObject({ key: z.string(), status: z.literal('replayed') }),
  z.strictObject({
    key: z.string(),
    status: z.literal('rejected'),
    code: z.enum(SYNC_REJECTIONS),
    message: z.string(),
    /** The ledger's own error code, for REJECTED. */
    ledgerCode: z.string().optional(),
  }),
]);

export type ChangeResult = z.infer<typeof ChangeResultSchema>;

/**
 * EP-023: why the server refuses every sync of an account: suspended by an admin (D6), or an
 * admin account, which never syncs a personal profile (D9). The device pauses; nothing local
 * changes.
 */
export const SyncRefusalSchema = z.enum(['accountSuspended', 'adminAccount']);

export type SyncRefusal = z.infer<typeof SyncRefusalSchema>;

/**
 * Changes are applied in order and the server stops at the first rejection; the changes after it
 * get no result and are sent again later.
 */
export const PushResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('ok'),
    minDataFormat: z.number().int(),
    results: z.array(ChangeResultSchema),
  }),
  /** Below the server's minimum data format: sync pauses (ADR-018, D9). */
  z.strictObject({ status: z.literal('formatTooOld'), minDataFormat: z.number().int() }),
  /** Other pushes kept moving the account's data: try again later (D4). */
  z.strictObject({ status: z.literal('retryLater') }),
  /** EP-023: the account may not sync (D6, D9); nothing was written. */
  z.strictObject({ status: z.literal('refused'), reason: SyncRefusalSchema }),
]);

export type PushResponse = z.infer<typeof PushResponseSchema>;

/** One pulled row of any table, in `server_seq` order. */
export const PullRowSchema = z.strictObject({
  table: z.string(),
  seq: z.number().int(),
  data: z.looseObject({}),
});

export type PullRow = z.infer<typeof PullRowSchema>;

export const PullPageSchema = z.strictObject({
  minDataFormat: z.number().int(),
  rows: z.array(PullRowSchema),
  /** EP-023: the account may not sync (D6, D9); `rows` is then empty. */
  refused: SyncRefusalSchema.optional(),
});

export type PullPage = z.infer<typeof PullPageSchema>;

/**
 * Local dates of pulled ledger entries whose type or source this app does not know (D9), as a
 * JSON array in meta. Balances count those entries (ADR-018); reports cannot place them, so
 * they add to EP-049's incomplete-report count. Kept with the data, so backups carry it.
 */
export const UNKNOWN_ENTRY_DATES_META = 'sync.unknownEntryDates';

const KNOWN_ENTRY_TYPES: ReadonlySet<string> = new Set(LedgerEntryTypeSchema.options);
const KNOWN_SOURCE_TYPES: ReadonlySet<string> = new Set(LedgerSourceTypeSchema.options);

/** True when this app knows the entry's type and source (ADR-018). */
export function isKnownEntry(entry: { entryType: string; sourceType: string }): boolean {
  return KNOWN_ENTRY_TYPES.has(entry.entryType) && KNOWN_SOURCE_TYPES.has(entry.sourceType);
}

/** Parses the stored list; anything unreadable counts as empty. */
export function parseUnknownEntryDates(raw: string | null): string[] {
  if (raw === null || raw === '') return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((d): d is string => typeof d === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Ids of this device's own ledger entries that the server refused (EP-022, D2), as a JSON array
 * in meta. They stay in the ledger (ADR-002) and count nowhere: balances, daily totals, history
 * and reports skip them, so the device shows the synced version (D1). Kept with the data, so
 * backups carry it.
 */
export const HELD_OUT_ENTRIES_META = 'sync.heldOutEntries';

/**
 * Server entries that stand in for a held-out entry of the same id (EP-022), as a JSON object
 * from id to entry. Recurring postings derive their ids (ADR-027), so a refused posting and the
 * other device's posting of the same occurrence share ids. Stored entries are never changed
 * (ADR-002), so reads return the server's entry in place of this device's. Kept with the data.
 */
export const REPLACED_ENTRIES_META = 'sync.replacedEntries';

/**
 * Ids of pulled records this app holds because it cannot store them (ADR-018, ADR-051): a newer
 * `schemaVersion`, or a field it knows with a value it does not. As a JSON array in meta. The
 * device's own copy of such a record, and records that depend on it, are read-only until an
 * update stores the held copy. Kept with the data, so backups carry it.
 */
export const HELD_IDS_META = 'sync.heldIds';

/**
 * How many held records of tables that reports read but that carry no date (wallets, categories,
 * budgets, member budgets, exchange rates), as a number in meta. While above zero, every report
 * says it may be incomplete (ADR-051).
 */
export const HELD_UNDATED_META = 'sync.heldUndated';

/** Parses the stored id list; anything unreadable counts as empty. */
export function parseHeldIds(raw: string | null): Set<string> {
  return new Set(parseUnknownEntryDates(raw));
}

/** Parses the stored list; anything unreadable counts as empty. */
export function parseHeldOutEntries(raw: string | null): string[] {
  return parseUnknownEntryDates(raw);
}

/**
 * Why a change was set aside (EP-022): `conflict`, another device changed the record first
 * (VERSION_CONFLICT); `rejected`, the ledger rules refused it on the account's data (for example
 * an over-refund, D8); `failed`, a defect (POSTING_MISMATCH, VALIDATION_ERROR).
 */
export type ConflictReason = 'conflict' | 'rejected' | 'failed';

/** One record of a set-aside change: what it was before, and this device's version. */
export interface ConflictRecord {
  table: SyncTable;
  id: Uuid;
  /** The synced copy the change started from; null for a record the change created. */
  base: Record<string, unknown> | null;
  /** This device's version, as it was when set aside. */
  mine: Record<string, unknown>;
}

/**
 * A refused change and the later local changes to the same records (D9), kept on this device
 * only (D3). Its records show the synced copy and its entries are held out until the user
 * resolves it (ADR-007).
 */
export interface ConflictGroup {
  /** Outbox key of the first refused change. */
  key: string;
  reason: ConflictReason;
  /** The server's code, or the ledger's code for `rejected`. */
  code: string;
  message: string | null;
  records: ConflictRecord[];
  /** Idempotency keys and commands of the changes set aside, for the audit trail. */
  changes: { key: string; command: ChangeSet['command'] }[];
  heldOut: Uuid[];
  /** The held-out entries as this device posted them, for the audit trail. */
  entries: LedgerEntry[];
  setAsideAt: string;
}

export function conflictReasonOf(code: string): ConflictReason {
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'POSTING_MISMATCH' || code === 'VALIDATION_ERROR') return 'failed';
  return 'rejected';
}
