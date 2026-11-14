// EP-021: the device side of sync (plan section 2). Push sends outbox items in order; pull
// applies the account's rows after the cursor, one page per local transaction, and moves the
// cursor in that same transaction (ADR-007). Runs outside React (ADR-015); the D8 triggers are
// in the application's SyncController.
import {
  CloudLinkSchema,
  DATA_FORMAT,
  UNKNOWN_ENTRY_DATES_META,
  isFinancialTable,
  isKnownEntry,
  parseUnknownEntryDates,
  localTableOf,
  type LedgerEntry,
  type PullRow,
  type PushRequest,
  type PushResponse,
  type PullPage,
  type RecordRevision,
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
  recordKey,
  type LocalStore,
  type OutboxItem,
  type StoreTx,
  type SyncItem,
} from '@expense-planner/data-access';

/** The server, as the device reaches it (implemented over Supabase in data-access). */
export interface SyncTransport {
  push(request: PushRequest): Promise<PushResponse>;
  pull(after: number, limit: number): Promise<PullPage>;
}

export type PauseReason = 'formatTooOld' | 'idTaken';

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

  /** Push, then pull. Network failures throw (the caller backs off, D8). */
  async sync(): Promise<SyncOutcome> {
    const link = await this.store.transaction(readLink);
    if (link === null) return { status: 'notLinked' };
    // A pause is checked again on every sync: an app update or the server lifts it.
    this.pulled = 0;
    const pushed = await this.push(link.profileId);
    if (pushed !== null) return { status: 'paused', reason: pushed };
    const pulled = await this.pull(link.profileId);
    if (pulled !== null) return { status: 'paused', reason: pulled };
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
      const byKey = new Map(items.map((i) => [outboxOf(i).change.key, i]));
      let idTaken = false;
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
          const parked: OutboxItem = {
            ...outboxOf(item),
            status: 'parked',
            code: result.ledgerCode ?? result.code,
            message: result.message,
          };
          await tx.putSyncItem('outbox', item.key, parked);
        }
      });
      if (idTaken) return this.pause('idTaken');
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
      await this.store.transaction((tx) => applyPage(tx, profileId, page.rows));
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
    if (await putPulled(tx, table, held.data)) await tx.putSyncItem('holding', item.key, null);
  }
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
    await tx.put(table, data as never, local?.version ?? null);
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
async function applyPage(tx: StoreTx, ownerId: Uuid, rows: readonly PullRow[]): Promise<void> {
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
  for (const row of rows) {
    cursor = Math.max(cursor, row.seq);
    const data = row.data;
    switch (row.table) {
      case 'ledger_entries': {
        const entry = data as unknown as LedgerEntry;
        if (await hasEntry(entry)) break;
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
        if (!existing.some((r) => r.id === revision.id)) await tx.appendRevisions([revision]);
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
        await applyRecord(
          tx,
          table,
          data,
          row,
          waiting.get(recordKey(table, String(data['id']))) ?? [],
        );
      }
    }
  }
  await tx.setMeta(CURSOR_META, String(cursor));
  await bumpLedgerRevision(tx);
}

async function hold(tx: StoreTx, row: PullRow): Promise<void> {
  await tx.putSyncItem('holding', recordKey(row.table, String(row.data['id'])), {
    table: row.table,
    seq: row.seq,
    data: row.data,
  });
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
): Promise<void> {
  const id = String(server['id']);
  const key = recordKey(table, id);
  if (waiting.length === 0) {
    if (!(await putPulled(tx, table, server))) await hold(tx, row);
    return;
  }
  const local = (await tx.get(table, id)) as Record<string, unknown> | null;
  if (local !== null && fingerprint(local) === fingerprint(server)) return;
  const [only] = waiting;
  const item = only && waiting.length === 1 ? outboxOf(only) : null;
  const base = item?.bases[key];
  if (only && item && local && base && item.change.command === null && !isFinancialTable(table)) {
    const merge = mergeFields(base, local, server);
    if (merge.ok) {
      const merged = {
        ...merge.merged,
        version: Number(server['version']) + 1,
        updatedAt: local['updatedAt'],
        deviceId: local['deviceId'],
      };
      await tx.put(table, merged as never, Number(local['version']));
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
      delete rebased.message;
      await tx.putSyncItem('outbox', only.key, rebased);
      await tx.putSyncItem('conflict', key, null);
      return;
    }
  }
  await tx.putSyncItem('conflict', key, { table, server, seq: row.seq });
}

/**
 * The `sync` port of a profile session (application `SyncSessionPort`): the local status, and a
 * sync over a transport, which is the signed-in cloud account.
 */
export function syncSession(store: LocalStore, clock: Clock, options: SyncEngineOptions = {}) {
  const idle: SyncTransport = {
    push: () => Promise.reject(new Error('sync: no transport')),
    pull: () => Promise.reject(new Error('sync: no transport')),
  };
  return {
    status: () => new SyncEngine(store, idle, clock, options).status(),
    run: (transport: SyncTransport) => new SyncEngine(store, transport, clock, options).sync(),
  };
}
