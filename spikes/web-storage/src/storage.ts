// EP-003a spike only: IndexedDB behaviour checks through Dexie, called from Playwright.
// Not production code; the real web adapter is EP-005.
import { Dexie, type EntityTable } from 'dexie';

export interface Row {
  id: string;
  seq: number;
  amountMinor: number;
  currency?: string;
}

class SpikeDb extends Dexie {
  declare rows: EntityTable<Row, 'id'>;

  constructor(name: string, version: 1 | 2) {
    super(name);
    this.version(1).stores({ rows: 'id, seq' });
    if (version === 2) {
      this.version(2)
        .stores({ rows: 'id, seq, currency' })
        .upgrade((tx) =>
          tx
            .table<Row>('rows')
            .toCollection()
            .modify((row) => {
              row.currency ??= 'SAR';
            }),
        );
    }
  }
}

const open = new Map<string, SpikeDb>();
const versionChanges = new Map<string, number>();
const closeEvents = new Map<string, number>();

function db(name: string, version: 1 | 2 = 1): SpikeDb {
  const key = `${name}@${version}`;
  let instance = open.get(key);
  if (!instance) {
    instance = new SpikeDb(name, version);
    // Dexie closes the connection on versionchange so another tab can upgrade.
    instance.on('versionchange', () => {
      versionChanges.set(name, (versionChanges.get(name) ?? 0) + 1);
    });
    instance.on('close', () => {
      closeEvents.set(name, (closeEvents.get(name) ?? 0) + 1);
    });
    open.set(key, instance);
  }
  return instance;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | 'timeout'> {
  return Promise.race([
    promise,
    new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), ms)),
  ]);
}

export interface StorageInfo {
  storageManager: boolean;
  persistedBefore: boolean | 'n/a';
  /** true/false from persist(), or 'timeout', 'n/a' or an error name. */
  persistResult: boolean | string;
  persistedAfter: boolean | 'n/a';
  quotaMB: number | 'n/a';
  usageMB: number | 'n/a';
  secureContext: boolean;
}

export async function storageInfo(): Promise<StorageInfo> {
  const sm = navigator.storage as StorageManager | undefined;
  if (!sm?.persist) {
    return {
      storageManager: false,
      persistedBefore: 'n/a',
      persistResult: 'n/a',
      persistedAfter: 'n/a',
      quotaMB: 'n/a',
      usageMB: 'n/a',
      secureContext: isSecureContext,
    };
  }
  const persistedBefore = await sm.persisted();
  // Some browsers ask the user; a pending prompt is reported as a timeout.
  let persistResult: StorageInfo['persistResult'];
  try {
    persistResult = await withTimeout(sm.persist(), 3000);
  } catch (error) {
    persistResult = error instanceof Error ? error.name : 'error';
  }
  const persistedAfter = await sm.persisted();
  const estimate = await sm.estimate();
  const mb = (bytes: number | undefined) =>
    bytes === undefined ? 'n/a' : Math.round(bytes / 1024 / 1024);
  return {
    storageManager: true,
    persistedBefore,
    persistResult,
    persistedAfter,
    quotaMB: mb(estimate.quota),
    usageMB: mb(estimate.usage),
    secureContext: isSecureContext,
  };
}

export function rowsFor(count: number, prefix = 'row'): Row[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i}`,
    seq: i,
    amountMinor: (i % 2 === 0 ? 1 : -1) * (i * 137),
  }));
}

/** Writes rows in one read-write transaction; returns elapsed time and the final count. */
export async function writeRows(
  name: string,
  count: number,
): Promise<{ ms: number; count: number }> {
  const store = db(name);
  const started = performance.now();
  await store.transaction('rw', store.rows, async () => {
    await store.rows.bulkAdd(rowsFor(count));
  });
  const ms = Math.round(performance.now() - started);
  return { ms, count: await store.rows.count() };
}

export async function readCheck(name: string): Promise<{
  count: number;
  firstSeq: number | null;
  lastSeq: number | null;
  sumMinor: number;
  ms: number;
}> {
  const store = db(name);
  const started = performance.now();
  const rows = await store.rows.orderBy('seq').toArray();
  const ms = Math.round(performance.now() - started);
  return {
    count: rows.length,
    firstSeq: rows[0]?.seq ?? null,
    lastSeq: rows.at(-1)?.seq ?? null,
    sumMinor: rows.reduce((sum, row) => sum + row.amountMinor, 0),
    ms,
  };
}

export async function count(name: string, version: 1 | 2 = 1): Promise<number> {
  return db(name, version).rows.count();
}

/** A thrown error and a duplicate key must each roll back the whole transaction. */
export async function abortChecks(name: string): Promise<{
  before: number;
  afterThrow: number;
  afterDuplicate: number;
  duplicateError: string;
}> {
  const store = db(name);
  await store.rows.put({ id: 'existing', seq: -1, amountMinor: 0 });
  const before = await store.rows.count();
  try {
    await store.transaction('rw', store.rows, async () => {
      await store.rows.bulkAdd(rowsFor(2, 'abort'));
      throw new Error('simulated failure after writes');
    });
  } catch {
    // expected
  }
  const afterThrow = await store.rows.count();
  let duplicateError = 'none';
  try {
    await store.transaction('rw', store.rows, async () => {
      await store.rows.add({ id: 'fresh-1', seq: 900, amountMinor: 5 });
      await store.rows.add({ id: 'existing', seq: 901, amountMinor: 5 });
    });
  } catch (error) {
    duplicateError = error instanceof Error ? error.name : 'unknown';
  }
  return { before, afterThrow, afterDuplicate: await store.rows.count(), duplicateError };
}

/** Writing the same key twice (a retried command) must leave one row. */
export async function idempotentPut(name: string): Promise<{ before: number; after: number }> {
  const store = db(name);
  const before = await store.rows.count();
  const row = { id: 'cmd-7f3a', seq: 7, amountMinor: 1500 };
  await store.rows.put(row);
  await store.rows.put(row);
  return { before, after: await store.rows.count() };
}

export async function openVersion(
  name: string,
  version: 1 | 2,
): Promise<{ verno: number; count: number; withCurrency: number }> {
  const store = db(name, version);
  await store.open();
  const rows = await store.rows.toArray();
  return {
    verno: store.verno,
    count: rows.length,
    withCurrency: rows.filter((row) => row.currency !== undefined).length,
  };
}

export function versionChangeCount(name: string): number {
  return versionChanges.get(name) ?? 0;
}

/** Dexie 'close' events: the connection was closed by the browser, not by the app. */
export function closeEventCount(name: string): number {
  return closeEvents.get(name) ?? 0;
}

export function isOpen(name: string, version: 1 | 2 = 1): boolean {
  return open.get(`${name}@${version}`)?.isOpen() ?? false;
}
