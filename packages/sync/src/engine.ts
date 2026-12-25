// EP-021: the device side of sync (plan section 2). Push sends outbox items in order; pull
// applies the account's rows after the cursor, one page per local transaction, and moves the
// cursor in that same transaction (ADR-007). Runs outside React (ADR-015); the D8 triggers are
// in the application's SyncController.
import {
  CloudLinkSchema,
  DATA_FORMAT,
  UNKNOWN_ENTRY_DATES_META,
  HELD_IDS_META,
  HELD_UNDATED_META,
  cloudTableOf,
  parseHeldIds,
  conflictReasonOf,
  isFinancialTable,
  isKnownEntry,
  parseUnknownEntryDates,
  localTableOf,
  type ConflictGroup,
  type ConflictRecord,
  type LedgerEntry,
  type PullRow,
  type PushRequest,
  type PushResponse,
  type PullPage,
  type RecordRevision,
  type SyncRefusal,
  type SyncTable,
  type Uuid,
} from '@expense-planner/contracts';
import { fingerprint, mergeFields, type Clock, type LedgerSuccess } from '@expense-planner/domain';
import {
  CURSOR_META,
  LINK_META,
  SYNC_STATE_META,
  StoreError,
  bumpLedgerRevision,
  holdOutEntries,
  readHeldOut,
  rebuildWalletDayTotals,
  recordKey,
  replaceHeldOutEntry,
  type LocalStore,
  type RecordingStore,
  type OutboxItem,
  type StoreTx,
  type SyncItem,
} from '@expense-planner/data-access';

/** The server, as the device reaches it (implemented over Supabase in data-access). */
export interface SyncTransport {
  push(request: PushRequest): Promise<PushResponse>;
  pull(after: number, limit: number): Promise<PullPage>;
}

/**
 * Why sync stops until something changes. `uploadRefused` (EP-100): the server refused part of
 * the history uploaded at linking; it stays queued and nothing on the device changes.
 * `accountSuspended` and `adminAccount` (EP-023, D6 and D9): the server refuses every sync of
 * the account; a restore lifts the first on the next sync.
 */
export type PauseReason = 'formatTooOld' | 'idTaken' | 'uploadRefused' | SyncRefusal;

/** Stored under `cloud.sync`. */
export interface SyncState {
  paused: PauseReason | null;
  lastSyncedAt: string | null;
}

export interface SyncStatus extends SyncState {
  /** Outbox items waiting to be sent. */
  waiting: number;
  /** Changes the server refused and server versions kept aside: they need review (EP-022). */
  needsReview: number;
}

export type SyncOutcome =
  /** `pulled`: rows applied from the server, so screens know to refresh. */
  | { status: 'synced'; pulled: number }
  | { status: 'paused'; reason: PauseReason }
  | { status: 'notLinked' };

/** The server asked to try later (D4). */
export class SyncRetryLater extends Error {
  constructor() {
    super('sync: the server asked to try again later');
    this.name = 'SyncRetryLater';
  }
}

export interface SyncEngineOptions {
  /** Outbox items per push (the server takes at most 50). */
  pushBatch?: number;
  pullPage?: number;
  dataFormat?: number;
}

async function readState(tx: StoreTx): Promise<SyncState> {
  const raw = await tx.getMeta(SYNC_STATE_META);
  if (raw === null || raw === '') return { paused: null, lastSyncedAt: null };
  try {
    return { paused: null, lastSyncedAt: null, ...(JSON.parse(raw) as Partial<SyncState>) };
  } catch {
    return { paused: null, lastSyncedAt: null };
  }
}

async function writeState(tx: StoreTx, change: Partial<SyncState>): Promise<void> {
  await tx.setMeta(SYNC_STATE_META, JSON.stringify({ ...(await readState(tx)), ...change }));
}

async function readLink(tx: StoreTx) {
  const raw = await tx.getMeta(LINK_META);
  if (raw === null || raw === '') return null;
  try {
    const parsed = CloudLinkSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const outboxOf = (item: SyncItem) => item.data as OutboxItem;

/**
 * Items that can go now, in order: a parked item holds back every later item that writes one of
 * its records (D5); items for other records continue.
 */
export function sendable(items: readonly SyncItem[], limit: number): SyncItem[] {
  const blocked = new Set<string>();
  const out: SyncItem[] = [];
  for (const item of items) {
    const data = outboxOf(item);
    if (data.status === 'parked' || data.touches.some((k) => blocked.has(k))) {
      for (const k of data.touches) blocked.add(k);
      continue;
    }
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export class SyncEngine {
  private readonly pushBatch: number;
  private readonly pullPage: number;
  private readonly dataFormat: number;
  private pulled = 0;

  constructor(
    /** The profile's store without recording, so pulled rows add no outbox items. */
    private readonly store: LocalStore,
    private readonly transport: SyncTransport,
    private readonly clock: Clock,
    options: SyncEngineOptions = {},
  ) {
    this.pushBatch = options.pushBatch ?? 20;
    this.pullPage = options.pullPage ?? 500;
    this.dataFormat = options.dataFormat ?? DATA_FORMAT;
  }

  async status(): Promise<SyncStatus> {
    return this.store.transaction(async (tx) => {
      const state = await readState(tx);
      const outbox = (await tx.listSyncItems('outbox')).map(outboxOf);
      const conflicts = await tx.listSyncItems('conflict');
      return {
        ...state,
        waiting: outbox.filter((i) => i.status === 'pending').length,
        needsReview: outbox.filter((i) => i.status === 'parked').length + conflicts.length,
      };
    });
  }

  /** Changes set aside for review, oldest first (EP-022). */
  async conflicts(): Promise<ConflictGroup[]> {
    return this.store.transaction(async (tx) =>
      (await tx.listSyncItems('conflict')).map((i) => i.data).filter(isGroup),
    );
  }

  /**
   * Closes a set-aside change once the user has chosen (EP-022, D4). Its entries stay held out
   * and its records keep what the choice wrote.
   */
  async dismiss(key: string): Promise<void> {
    await this.store.transaction(async (tx) => {
      await tx.putSyncItem('conflict', key, null);
    });
  }

  /** Push, then pull. Network failures throw (the caller backs off, D8). */
  async sync(): Promise<SyncOutcome> {
    const link = await this.store.transaction(readLink);
    if (link === null) return { status: 'notLinked' };
    // A pause is checked again on every sync: an app update or the server lifts it.
    this.pulled = 0;
    const pushed = await this.push(link.profileId);
    if (pushed !== null) return { status: 'paused', reason: pushed };
    // A refusal with no newer server copy to wait for is set aside now (D8). A version conflict
    // waits for the pull, where a settings record may still merge (D5).
    await this.store.transaction((tx) =>
      setAsideParked(tx, this.clock, (item) => item.code !== 'VERSION_CONFLICT'),
    );
    const pulled = await this.pull(link.profileId);
    if (pulled !== null) return { status: 'paused', reason: pulled };
    await this.store.transaction((tx) => setAsideParked(tx, this.clock, () => true));
    await this.store.transaction((tx) =>
      writeState(tx, { paused: null, lastSyncedAt: this.clock.now() }),
    );
    return { status: 'synced', pulled: this.pulled };
  }

  private async pause(reason: PauseReason): Promise<PauseReason> {
    await this.store.transaction((tx) => writeState(tx, { paused: reason }));
    return reason;
  }

  /** Sends outbox items until none can go. Returns a pause reason, or null. */
  async push(profileId: Uuid): Promise<PauseReason | null> {
    for (;;) {
      const items = await this.store.transaction(async (tx) =>
        sendable(await tx.listSyncItems('outbox'), this.pushBatch),
      );
      if (items.length === 0) return null;
      const response = await this.transport.push({
        dataFormat: this.dataFormat,
        profileId,
        changes: items.map((i) => outboxOf(i).change),
      });
      if (response.status === 'formatTooOld') return this.pause('formatTooOld');
      if (response.status === 'retryLater') throw new SyncRetryLater();
      if (response.status === 'refused') return this.pause(response.reason);
      const byKey = new Map(items.map((i) => [outboxOf(i).change.key, i]));
      let idTaken = false;
      let uploadRefused = false;
      let progressed = false;
      await this.store.transaction(async (tx) => {
        for (const result of response.results) {
          const item = byKey.get(result.key);
          if (!item) continue;
          progressed = true;
          if (result.status !== 'rejected') {
            await tx.putSyncItem('outbox', item.key, null);
            continue;
          }
          if (result.code === 'ID_TAKEN') {
            idTaken = true;
            continue;
          }
          // EP-100: the history uploaded at linking holds the device's whole past. Setting it
          // aside would void and hide every record in it (EP-022, D8), so it stays queued.
          if (outboxOf(item).change.kind === 'baseline') {
            uploadRefused = true;
            continue;
          }
          const parked: OutboxItem = {
            ...outboxOf(item),
            status: 'parked',
            code: result.code,
            ...(result.ledgerCode === undefined ? {} : { ledgerCode: result.ledgerCode }),
            message: result.message,
          };
          await tx.putSyncItem('outbox', item.key, parked);
        }
      });
      if (idTaken) return this.pause('idTaken');
      if (uploadRefused) return this.pause('uploadRefused');
      if (!progressed) throw new Error('sync: the server answered none of the changes sent');
    }
  }

  /** Applies pages after the cursor until none is left. Returns a pause reason, or null. */
  async pull(profileId: Uuid): Promise<PauseReason | null> {
    await this.store.transaction((tx) => releaseHeld(tx));
    for (;;) {
      const cursor = await this.store.transaction(async (tx) =>
        Number((await tx.getMeta(CURSOR_META)) ?? '0'),
      );
      const page = await this.transport.pull(cursor, this.pullPage);
      if (page.refused !== undefined) return this.pause(page.refused);
      if (page.minDataFormat > this.dataFormat) return this.pause('formatTooOld');
      if (page.rows.length === 0) {
        await this.store.transaction(async (tx) => {
          const link = await readLink(tx);
          if (link?.awaitingData) {
            await tx.setMeta(LINK_META, JSON.stringify({ ...link, awaitingData: false }));
          }
        });
        return null;
      }
      await this.store.transaction((tx) => applyPage(tx, profileId, page.rows, this.clock));
      this.pulled += page.rows.length;
    }
  }
}

/** Rows of a table this app could not store before, tried again (an app update may know it). */
async function releaseHeld(tx: StoreTx): Promise<void> {
  for (const item of await tx.listSyncItems('holding')) {
    const held = item.data as { table: string; data: Record<string, unknown> };
    const table = localTableOf(held.table);
    if (table === null) continue;
    // putPulled clears the holding item, its id and its counts once the row is stored.
    await putPulled(tx, table, held.data);
  }
}

/** Clears a held row once this app has stored the server's copy (ADR-051). */
async function release(tx: StoreTx, cloudTable: string, id: string): Promise<void> {
  const key = recordKey(cloudTable, id);
  const item = await tx.getSyncItem('holding', key);
  if (item === null) return;
  const held = item.data as { table: string; data: Record<string, unknown> };
  await tx.putSyncItem('holding', key, null);
  await countHeldDate(tx, held.table, held.data, -1);
  await markHeldId(tx, id, -1);
}

/** Keeps the ids of held rows, so local writes to them and to what depends on them fail. */
async function markHeldId(tx: StoreTx, id: string, change: 1 | -1): Promise<void> {
  const ids = parseHeldIds(await tx.getMeta(HELD_IDS_META));
  if (change === 1) ids.add(id);
  else ids.delete(id);
  await tx.setMeta(HELD_IDS_META, JSON.stringify([...ids].sort()));
}

/**
 * Writes a pulled record over an older local one, or over one at the same version that differs:
 * with no local change waiting, the server's copy wins, as when the same recurring occurrence
 * was made on two devices and the server kept the first one's. False when this app cannot
 * store it.
 */
async function putPulled(
  tx: StoreTx,
  table: SyncTable,
  data: Record<string, unknown>,
): Promise<boolean> {
  const id = String(data['id']);
  const local = (await tx.get(table, id)) as ({ version: number } & Record<string, unknown>) | null;
  const version = Number(data['version']);
  if (local !== null && local.version > version) return true;
  if (local !== null && local.version === version && fingerprint(local) === fingerprint(data))
    return true;
  try {
    await tx.put(table, data as never, local?.version ?? null, { received: true });
    await release(tx, cloudTableOf(table), id);
    return true;
  } catch (error) {
    if (
      error instanceof StoreError &&
      ['VALIDATION_ERROR', 'UPGRADE_REQUIRED'].includes(error.code)
    ) {
      return false;
    }
    throw error;
  }
}

/** One pulled page, in one local transaction with its cursor (ADR-007). */
async function applyPage(
  tx: StoreTx,
  ownerId: Uuid,
  rows: readonly PullRow[],
  clock: Clock,
): Promise<void> {
  const outbox = await tx.listSyncItems('outbox');
  const waiting = new Map<string, SyncItem[]>();
  for (const item of outbox) {
    for (const key of outboxOf(item).touches) waiting.set(key, [...(waiting.get(key) ?? []), item]);
  }
  const knownEntries = new Map<Uuid, Set<Uuid>>();
  const hasEntry = async (entry: LedgerEntry) => {
    let ids = knownEntries.get(entry.sourceId);
    if (!ids) {
      ids = new Set<Uuid>();
      let after: string | null = null;
      do {
        const page = await tx.listEntries({ ownerId, sourceId: entry.sourceId, after, limit: 500 });
        for (const e of page.items) ids.add(e.id);
        after = page.next;
      } while (after !== null);
      knownEntries.set(entry.sourceId, ids);
    }
    return ids.has(entry.id);
  };

  let cursor = 0;
  let rebuild = false;
  for (const row of rows) {
    cursor = Math.max(cursor, row.seq);
    const data = row.data;
    switch (row.table) {
      case 'ledger_entries': {
        const entry = data as unknown as LedgerEntry;
        if (await hasEntry(entry)) break;
        if ((await readHeldOut(tx)).has(entry.id)) {
          // EP-022: this device's refused entry of the same derived id gives way to the server's.
          await replaceHeldOutEntry(tx, entry);
          rebuild = true;
          knownEntries.get(entry.sourceId)?.add(entry.id);
          break;
        }
        await tx.appendEntries([entry], { pulled: true });
        knownEntries.get(entry.sourceId)?.add(entry.id);
        if (!isKnownEntry(entry)) {
          const dates = parseUnknownEntryDates(await tx.getMeta(UNKNOWN_ENTRY_DATES_META));
          dates.push(entry.occurredLocalDate);
          await tx.setMeta(UNKNOWN_ENTRY_DATES_META, JSON.stringify(dates));
        }
        break;
      }
      case 'record_revisions': {
        const revision = data as unknown as RecordRevision;
        const existing = await tx.listRevisions({ ownerId, recordId: revision.recordId });
        if (!existing.some((r) => r.id === revision.id)) {
          // ADR-051: a revision from a newer app keeps the fields this one does not know.
          await tx.appendRevisions([revision], { pulled: true });
        }
        break;
      }
      case 'processed_commands': {
        const key = String(data['key']);
        if (!('outcome' in data) || (await tx.getCommand(key)) !== null) break;
        await tx.putCommand({
          key,
          fingerprint: String(data['fingerprint']),
          outcome: data['outcome'] as LedgerSuccess,
        });
        break;
      }
      default: {
        const table = localTableOf(row.table);
        if (table === null) {
          await hold(tx, row);
          break;
        }
        // An earlier row of this page may have set some of them aside.
        const still: SyncItem[] = [];
        for (const item of waiting.get(recordKey(table, String(data['id']))) ?? []) {
          if ((await tx.getSyncItem('outbox', item.key)) !== null) still.push(item);
        }
        await applyRecord(tx, table, data, row, still, clock);
      }
    }
  }
  await tx.setMeta(CURSOR_META, String(cursor));
  if (rebuild) await rebuildWalletDayTotals(tx, ownerId);
  await bumpLedgerRevision(tx);
}

async function hold(tx: StoreTx, row: PullRow): Promise<void> {
  const key = recordKey(row.table, String(row.data['id']));
  const already = (await tx.getSyncItem('holding', key)) !== null;
  await tx.putSyncItem('holding', key, {
    table: row.table,
    seq: row.seq,
    data: row.data,
  });
  // EP-116 (ADR-050, safeguard 7): a financial record this app cannot store, such as a newer kind
  // of refund, leaves its reports incomplete; its date joins EP-049's incomplete-report count
  // until an app update can store it.
  if (!already) {
    await countHeldDate(tx, row.table, row.data, 1);
    await markHeldId(tx, String(row.data['id']), 1);
  }
}

/** Tables that reports read whose records carry no date (ADR-051). */
const UNDATED_REPORT_TABLES: ReadonlySet<string> = new Set([
  'wallets',
  'categories',
  'budgets',
  'member_budgets',
  'exchange_rates',
]);

async function countHeldDate(
  tx: StoreTx,
  table: string,
  data: Record<string, unknown>,
  change: 1 | -1,
): Promise<void> {
  if (UNDATED_REPORT_TABLES.has(table)) {
    // ADR-051: a held wallet, category or budget changes figures on any date.
    const count = Number((await tx.getMeta(HELD_UNDATED_META)) ?? '0') || 0;
    await tx.setMeta(HELD_UNDATED_META, String(Math.max(0, count + change)));
    return;
  }
  const date = data['occurredLocalDate'];
  if (!isFinancialTable(table as SyncTable) || typeof date !== 'string') return;
  const dates = parseUnknownEntryDates(await tx.getMeta(UNKNOWN_ENTRY_DATES_META));
  if (change === 1) dates.push(date);
  else {
    const at = dates.indexOf(date);
    if (at === -1) return;
    dates.splice(at, 1);
  }
  await tx.setMeta(UNKNOWN_ENTRY_DATES_META, JSON.stringify(dates));
}

/**
 * A pulled record. With no local change waiting for it, a newer version replaces the local one.
 * Otherwise it never overwrites the local change (ADR-007): a settings record whose two sides
 * changed different fields is merged and the waiting change rebased on the server's version
 * (D5); anything else is kept aside for review (EP-022).
 */
async function applyRecord(
  tx: StoreTx,
  table: SyncTable,
  server: Record<string, unknown>,
  row: PullRow,
  waiting: readonly SyncItem[],
  clock: Clock,
): Promise<void> {
  const id = String(server['id']);
  const key = recordKey(table, id);
  if (waiting.length === 0) {
    if (!(await putPulled(tx, table, server))) await hold(tx, row);
    return;
  }
  const local = (await tx.get(table, id)) as Record<string, unknown> | null;
  if (local !== null && fingerprint(local) === fingerprint(server)) return;
  // No newer than the copy the waiting change started from: this device's own change, echoed.
  const sent = outboxOf(waiting[0]!).change.records.find(
    (r) => r.table === table && r.record.id === id,
  );
  if (sent && sent.baseVersion !== null && Number(server['version']) <= sent.baseVersion) return;
  if (
    NEWER_WINS_TABLES.has(table) &&
    local !== null &&
    waiting.every((w) => outboxOf(w).touches.length === 1)
  ) {
    await newerWins(tx, table, server, row, waiting, local);
    return;
  }
  const [only] = waiting;
  const item = only && waiting.length === 1 ? outboxOf(only) : null;
  // A record with a derived id that both devices created offline (Batch 11, option A): the second
  // create merges against an empty record, so different fields combine; the same field set to
  // different values still waits for review.
  const base =
    item?.bases[key] ??
    (DERIVED_ID_TABLES.has(table) && sent?.baseVersion === null && local
      ? // Only the creation time differs by nature; the merged record keeps the server's.
        { createdAt: local['createdAt'] }
      : undefined);
  if (only && item && local && base && item.change.command === null && !isFinancialTable(table)) {
    const merge = mergeFields(base, local, server);
    if (merge.ok) {
      const merged = {
        ...merge.merged,
        version: Number(server['version']) + 1,
        updatedAt: local['updatedAt'],
        deviceId: local['deviceId'],
      };
      await tx.put(table, merged as never, Number(local['version']), { received: true });
      const stored = (await tx.get(table, id)) as Record<string, unknown>;
      const rebased: OutboxItem = {
        ...item,
        status: 'pending',
        change: {
          ...item.change,
          records: item.change.records.map((r) =>
            r.table === table && r.record.id === id
              ? { table, baseVersion: Number(server['version']), record: stored as never }
              : r,
          ),
        },
        bases: { ...item.bases, [key]: server },
      };
      delete rebased.code;
      delete rebased.ledgerCode;
      delete rebased.message;
      await tx.putSyncItem('outbox', only.key, rebased);
      await tx.putSyncItem('conflict', key, null);
      return;
    }
  }
  // EP-022, D1 and D2: the synced copy counts; this device's change is set aside for review.
  await setAside(tx, waiting[0]!.key, 'VERSION_CONFLICT', null, clock);
  if (!(await putPulled(tx, table, server))) await hold(tx, row);
}

/**
 * Tables where a clash never waits for review: Home preferences hold no money and are easy to set
 * again (Batch 8, D5).
 */
const NEWER_WINS_TABLES: ReadonlySet<SyncTable> = new Set([
  'dashboard_preferences',
  // EP-103 (D8): the profile settings that sync; the latest change of each setting wins.
  'profile_settings',
]);

/**
 * Newer-wins tables whose fields start empty (null): when two devices both create the record
 * offline, a setting changed on only one of them keeps that change, and a setting changed on both
 * takes the newer one (EP-103, D8).
 */
const EMPTY_BASE_TABLES: ReadonlySet<SyncTable> = new Set(['profile_settings']);

/** Settings tables whose ids are derived, one record per wallet or per profile (Batch 11). */
const DERIVED_ID_TABLES: ReadonlySet<SyncTable> = new Set(['wallet_details', 'household']);

/**
 * D5: fields only one side changed keep that change; a field both changed takes the newer side's
 * value (by `updatedAt`). When the result is the server's copy, the waiting changes are dropped;
 * otherwise this device's record is rebased on the server's version and sent as one change.
 */
async function newerWins(
  tx: StoreTx,
  table: SyncTable,
  server: Record<string, unknown>,
  row: PullRow,
  waiting: readonly SyncItem[],
  local: Record<string, unknown>,
): Promise<void> {
  const id = String(server['id']);
  const key = recordKey(table, id);
  const localNewer = String(local['updatedAt']) > String(server['updatedAt']);
  const [first, ...rest] = waiting as [SyncItem, ...SyncItem[]];
  const item = outboxOf(first);
  const created = item.change.records.some(
    (r) => r.table === table && r.record.id === id && r.baseVersion === null,
  );
  // Without the copy the change started from, the newer side keeps every field it holds; a record
  // this device created against an empty start merges field by field (EP-103).
  const base =
    item.bases[key] ?? (EMPTY_BASE_TABLES.has(table) && created ? {} : localNewer ? server : local);
  const merge = mergeFields(base, local, server, () => (localNewer ? 'local' : 'server'));
  const merged = merge.ok ? merge.merged : server;
  for (const later of rest) await tx.putSyncItem('outbox', later.key, null);
  await tx.putSyncItem('conflict', key, null);
  if (fingerprint({ ...merged, version: 0 }) === fingerprint({ ...server, version: 0 })) {
    await tx.putSyncItem('outbox', first.key, null);
    try {
      await tx.put(table, server as never, Number(local['version']), { received: true });
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      await hold(tx, row);
    }
    return;
  }
  const next = {
    ...merged,
    version: Number(server['version']) + 1,
    updatedAt: localNewer ? local['updatedAt'] : server['updatedAt'],
    deviceId: local['deviceId'],
  };
  await tx.put(table, next as never, Number(local['version']), { received: true });
  const stored = (await tx.get(table, id)) as Record<string, unknown>;
  const rebased: OutboxItem = {
    ...item,
    status: 'pending',
    change: {
      ...item.change,
      records: item.change.records.map((r) =>
        r.table === table && r.record.id === id
          ? { table, baseVersion: Number(server['version']), record: stored as never }
          : r,
      ),
    },
    bases: { ...item.bases, [key]: server },
  };
  delete rebased.code;
  delete rebased.ledgerCode;
  delete rebased.message;
  await tx.putSyncItem('outbox', first.key, rebased);
}

function isGroup(data: unknown): data is ConflictGroup {
  return (
    typeof data === 'object' && data !== null && Array.isArray((data as ConflictGroup).records)
  );
}

/** The item and every later outbox item that writes one of the same records, in order (D9). */
export function chainOf(outbox: readonly SyncItem[], startKey: string): SyncItem[] {
  const start = outbox.findIndex((i) => i.key === startKey);
  if (start < 0) return [];
  const touched = new Set<string>(outboxOf(outbox[start]!).touches);
  const chain = [outbox[start]!];
  for (const item of outbox.slice(start + 1)) {
    const touches = outboxOf(item).touches;
    if (!touches.some((k) => touched.has(k))) continue;
    for (const k of touches) touched.add(k);
    chain.push(item);
  }
  return chain;
}

/**
 * Sets a refused change aside (EP-022), with the later changes to its records (D9): each record
 * goes back to the synced copy it started from, a record the change created is voided and hidden
 * on this device only, and the changes' entries are held out (D2). The change leaves the outbox,
 * so later edits start from the synced copy, and waits in a conflict group for the user (D4).
 */
export async function setAside(
  tx: StoreTx,
  startKey: string,
  code: string,
  message: string | null,
  clock: Clock,
): Promise<void> {
  const chain = chainOf(await tx.listSyncItems('outbox'), startKey);
  if (chain.length === 0) return;
  const records = new Map<string, ConflictRecord & { known: boolean }>();
  for (const item of chain) {
    const data = outboxOf(item);
    for (const r of data.change.records) {
      const key = recordKey(r.table, r.record.id);
      if (records.has(key)) continue;
      const base = r.baseVersion === null ? null : (data.bases[key] ?? undefined);
      records.set(key, {
        table: r.table,
        id: r.record.id,
        base: base ?? null,
        mine: r.record,
        known: base !== undefined,
      });
    }
  }
  const now = clock.now();
  for (const record of records.values()) {
    const local = (await tx.get(record.table, record.id)) as Record<string, unknown> | null;
    if (local === null) continue;
    record.mine = local;
    // Queued before EP-022: no synced copy was kept, so the record stays as it is.
    if (!record.known) continue;
    const restored =
      record.base !== null
        ? record.base
        : isFinancialTable(record.table)
          ? { ...local, status: 'void', deletedAt: now }
          : { ...local, deletedAt: now };
    await tx.put(record.table, restored as never, Number(local['version']), { received: true });
  }
  const entries = chain.flatMap((i) => outboxOf(i).change.entries) as LedgerEntry[];
  const heldOut = entries.map((e) => e.id);
  await holdOutEntries(tx, heldOut);
  const [first] = entries;
  if (first) await rebuildWalletDayTotals(tx, first.ownerId);
  for (const item of chain) await tx.putSyncItem('outbox', item.key, null);
  const group: ConflictGroup = {
    key: startKey,
    reason: conflictReasonOf(code),
    code,
    message,
    records: [...records.values()].map((r) => ({
      table: r.table,
      id: r.id,
      base: r.base,
      mine: r.mine,
    })),
    changes: chain.map((i) => ({
      key: outboxOf(i).change.key,
      command: outboxOf(i).change.command,
    })),
    heldOut,
    entries,
    setAsideAt: now,
  };
  await tx.putSyncItem('conflict', startKey, group);
  await bumpLedgerRevision(tx);
}

/** Sets aside the parked changes that `which` picks, oldest first. */
async function setAsideParked(
  tx: StoreTx,
  clock: Clock,
  which: (item: OutboxItem) => boolean,
): Promise<void> {
  for (;;) {
    const parked = (await tx.listSyncItems('outbox')).find(
      (i) => outboxOf(i).status === 'parked' && which(outboxOf(i)),
    );
    if (!parked) return;
    const data = outboxOf(parked);
    await setAside(tx, parked.key, data.code ?? 'VALIDATION_ERROR', data.message ?? null, clock);
  }
}

/**
 * The `sync` port of a profile session (application `SyncSessionPort`): the local status, and a
 * sync over a transport, which is the signed-in cloud account.
 */
export function syncSession(
  recording: RecordingStore,
  clock: Clock,
  options: SyncEngineOptions = {},
) {
  const store = recording.unrecorded;
  const idle: SyncTransport = {
    push: () => Promise.reject(new Error('sync: no transport')),
    pull: () => Promise.reject(new Error('sync: no transport')),
  };
  const local = () => new SyncEngine(store, idle, clock, options);
  return {
    status: () => local().status(),
    run: (transport: SyncTransport) => new SyncEngine(store, transport, clock, options).sync(),
    conflicts: () => local().conflicts(),
    read: (table: SyncTable, id: Uuid) =>
      store.transaction(async (tx) => (await tx.get(table, id)) as Record<string, unknown> | null),
    dismiss: (key: string) => local().dismiss(key),
    /**
     * Writes this device's version of a settings record over the synced copy, as a normal change
     * that syncs (EP-022, D4 "Use my version"). Financial records go through ledger commands.
     */
    writeRecord: (table: SyncTable, record: Record<string, unknown>, expectedVersion: number) =>
      recording.transaction(async (tx) => {
        if (isFinancialTable(table)) throw new Error(`sync: ${table} changes need a command`);
        await tx.put(
          table,
          { ...record, version: expectedVersion + 1, updatedAt: clock.now() } as never,
          expectedVersion,
        );
      }),
  };
}
