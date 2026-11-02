// Adapter conformance suite (EP-005). Framework-free so the same cases run under Vitest
// (SQLite on Node), in browser pages (IndexedDB via Playwright) and in the Android app
// (expo-sqlite with SQLCipher). Every LocalStore implementation must pass all cases.
import type { LedgerCommand, Wallet } from '@expense-planner/contracts';
import { walletBalance, type IdGenerator } from '@expense-planner/domain';
import { LedgerStore, TRANSACTIONS_SINCE_EXPORT } from '../ledgerStore.ts';
import { StoreError, type LocalStore } from '../store.ts';

export interface ConformanceResult {
  name: string;
  ok: boolean;
  error?: string;
}

/** Opens (or reopens) the store with this database name. */
export type OpenStore = (name: string) => Promise<LocalStore>;

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OWNER = uuid(0xa0);
const DEVICE = uuid(0xd0);
const NOW = '2026-11-02T09:00:00.000Z';
const WHEN = {
  occurredAt: '2026-11-01T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-01',
};

function wallet(n: number, name = `Wallet ${n}`): Wallet {
  return {
    id: uuid(n),
    ownerId: OWNER,
    createdAt: NOW,
    updatedAt: NOW,
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
    name,
    currency: 'SAR',
    type: 'cash',
    icon: null,
    sortOrder: n,
    archivedAt: null,
  };
}

function idsFrom(start: number): IdGenerator {
  let next = start;
  return { newId: () => uuid(next++) };
}

let keyCounter = 0x500000;
function command(type: string, payload: object, expectedVersion?: number): LedgerCommand {
  return {
    idempotencyKey: uuid(keyCounter++),
    actorId: OWNER,
    deviceId: DEVICE,
    issuedAt: NOW,
    ...(expectedVersion === undefined ? {} : { expectedVersion }),
    type,
    payload,
  } as LedgerCommand;
}

const opening = (w: number, amountMinor: number) =>
  command('wallet.postOpening', { walletId: uuid(w), amountMinor, ...WHEN });
const expense = (id: number, w: number, amountMinor: number) =>
  command('transaction.record', {
    transactionId: uuid(id),
    kind: 'expense',
    walletId: uuid(w),
    categoryId: null,
    amountMinor,
    note: null,
    affectsBalance: true,
    inReports: true,
    ...WHEN,
  });

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function rejectsWith(work: () => Promise<unknown>, code: string): Promise<void> {
  try {
    await work();
  } catch (error) {
    assert(
      error instanceof StoreError && error.code === code,
      `expected ${code}, got ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  throw new Error(`expected ${code}, but it succeeded`);
}

type Case = (open: OpenStore, db: string) => Promise<void>;

const CASES: [string, Case][] = [
  [
    'records: put, get and list in stable id order with paging',
    async (open, db) => {
      const store = await open(db);
      await store.transaction(async (tx) => {
        for (const n of [5, 2, 4, 1, 3]) await tx.put('wallets', wallet(n), null);
      });
      const pages: string[][] = [];
      let after: string | null = null;
      do {
        const page = await store.transaction((tx) =>
          tx.list('wallets', { ownerId: OWNER, after, limit: 2 }),
        );
        pages.push(page.items.map((w) => w.name));
        after = page.next;
      } while (after !== null);
      assert(
        JSON.stringify(pages) ===
          JSON.stringify([['Wallet 1', 'Wallet 2'], ['Wallet 3', 'Wallet 4'], ['Wallet 5']]),
        `unexpected pages ${JSON.stringify(pages)}`,
      );
      const got = await store.transaction((tx) => tx.get('wallets', uuid(3)));
      assert(got?.name === 'Wallet 3', 'get returned the wrong record');
      const other = await store.transaction((tx) => tx.list('wallets', { ownerId: uuid(0xb0) }));
      assert(other.items.length === 0, "another owner's list must be empty");
      await store.close();
    },
  ],
  [
    'records: version checks reject stale and duplicate writes',
    async (open, db) => {
      const store = await open(db);
      await store.transaction((tx) => tx.put('wallets', wallet(1), null));
      await rejectsWith(
        () => store.transaction((tx) => tx.put('wallets', wallet(1), null)),
        'VERSION_CONFLICT',
      );
      const renamed = { ...wallet(1, 'Cash'), version: 1 };
      await rejectsWith(
        () => store.transaction((tx) => tx.put('wallets', renamed, 3)),
        'VERSION_CONFLICT',
      );
      await store.transaction((tx) => tx.put('wallets', renamed, 0));
      const got = await store.transaction((tx) => tx.get('wallets', uuid(1)));
      assert(got?.name === 'Cash' && got.version === 1, 'versioned update not stored');
      await store.close();
    },
  ],
  [
    'records: tombstones hide records from lists but keep them',
    async (open, db) => {
      const store = await open(db);
      await store.transaction(async (tx) => {
        await tx.put('wallets', wallet(1), null);
        await tx.put('wallets', wallet(2), null);
        await tx.put('wallets', { ...wallet(2), version: 1, deletedAt: NOW }, 0);
      });
      const visible = await store.transaction((tx) => tx.list('wallets', { ownerId: OWNER }));
      const all = await store.transaction((tx) =>
        tx.list('wallets', { ownerId: OWNER, includeDeleted: true }),
      );
      const kept = await store.transaction((tx) => tx.get('wallets', uuid(2)));
      assert(visible.items.length === 1 && all.items.length === 2, 'tombstone filtering wrong');
      assert(kept?.deletedAt === NOW, 'tombstoned record was not kept');
      await store.close();
    },
  ],
  [
    'records: invalid data is rejected before anything is written',
    async (open, db) => {
      const store = await open(db);
      await rejectsWith(
        () => store.transaction((tx) => tx.put('wallets', { ...wallet(1), name: '  ' }, null)),
        'VALIDATION_ERROR',
      );
      const bad = { ...wallet(2), currency: 'XAU' } as unknown as Wallet;
      await rejectsWith(
        () => store.transaction((tx) => tx.put('wallets', bad, null)),
        'VALIDATION_ERROR',
      );
      const got = await store.transaction((tx) => tx.get('wallets', uuid(1)));
      assert(got === null, 'an invalid record was written');
      await store.close();
    },
  ],
  [
    'transactions: a failure part-way writes nothing',
    async (open, db) => {
      const store = await open(db);
      await store
        .transaction(async (tx) => {
          await tx.put('wallets', wallet(1), null);
          await tx.setMeta('k', 'v');
          throw new Error('simulated crash');
        })
        .catch(() => undefined);
      const [got, meta] = await store.transaction(async (tx) => [
        await tx.get('wallets', uuid(1)),
        await tx.getMeta('k'),
      ]);
      assert(got === null && meta === null, 'a rolled-back transaction left data behind');
      await store.close();
    },
  ],
  [
    'ledger entries: append-only, ordered, duplicates rejected',
    async (open, db) => {
      const store = await open(db);
      await store.transaction((tx) => tx.put('wallets', wallet(1), null));
      const ledger = new LedgerStore(store, OWNER, idsFrom(0x100));
      const loaded = await ledger.load();
      const done = await ledger.apply(loaded, opening(1, 20000));
      const entry = done.result.outcome.ok ? done.result.outcome.entries[0] : undefined;
      assert(entry !== undefined, 'opening was not posted');
      await rejectsWith(
        () => store.transaction((tx) => tx.appendEntries([entry])),
        'VALIDATION_ERROR',
      );
      const listed = await store.transaction((tx) =>
        tx.listEntries({ ownerId: OWNER, walletId: uuid(1) }),
      );
      assert(listed.items.length === 1 && listed.items[0]?.id === entry.id, 'entries listed wrong');
      await store.close();
    },
  ],
  [
    'ledger: AT-01 survives reopening, and a retry after reopening posts nothing',
    async (open, db) => {
      let store = await open(db);
      await store.transaction((tx) => tx.put('wallets', wallet(1), null));
      let ledger = new LedgerStore(store, OWNER, idsFrom(0x200));
      let loaded = (await ledger.apply(await ledger.load(), opening(1, 20000))).ledger;
      const spend = expense(0x300, 1, 5000);
      const first = await ledger.apply(loaded, spend);
      assert(first.status === 'committed', `expense not committed: ${first.status}`);
      await store.close();

      store = await open(db);
      ledger = new LedgerStore(store, OWNER, idsFrom(0x400));
      loaded = await ledger.load();
      assert(walletBalance(loaded.state.entries, uuid(1)) === 15000, 'balance is not 150.00 SAR');
      assert(loaded.state.transactions.size === 1, 'expected exactly one transaction');
      const retry = await ledger.apply(loaded, spend);
      assert(retry.status === 'replayed', `retry was ${retry.status}, not replayed`);
      const after = await ledger.load();
      assert(after.state.entries.length === loaded.state.entries.length, 'retry added entries');
      assert(after.revision === loaded.revision, 'retry changed the revision');
      const count = await store.transaction((tx) => tx.getMeta(TRANSACTIONS_SINCE_EXPORT));
      assert(count === '1', `transactions since export is ${String(count)}, expected 1`);
      await store.close();
    },
  ],
  [
    'ledger: a stale copy (another tab) is reloaded before committing',
    async (open, db) => {
      const store = await open(db);
      await store.transaction((tx) => tx.put('wallets', wallet(1), null));
      const tabA = new LedgerStore(store, OWNER, idsFrom(0x600));
      const tabB = new LedgerStore(store, OWNER, idsFrom(0x700));
      const base = (await tabA.apply(await tabA.load(), opening(1, 20000))).ledger;
      const staleB = await tabB.load();
      await tabA.apply(base, expense(0x800, 1, 1000));
      const fromB = await tabB.apply(staleB, expense(0x801, 1, 2000));
      assert(fromB.status === 'committed', `stale commit was ${fromB.status}`);
      const final = await tabA.load();
      assert(walletBalance(final.state.entries, uuid(1)) === 17000, 'one of the writes was lost');
      assert(final.revision === 3, `revision ${final.revision}, expected 3`);
      await store.close();
    },
  ],
  [
    'ledger: rejected commands write nothing',
    async (open, db) => {
      const store = await open(db);
      const ledger = new LedgerStore(store, OWNER, idsFrom(0x900));
      const loaded = await ledger.load();
      const cmd = expense(0xa00, 99, 100);
      const result = await ledger.apply(loaded, cmd);
      assert(result.status === 'rejected', 'expense to an unknown wallet was accepted');
      const [stored, after] = await Promise.all([
        store.transaction((tx) => tx.getCommand(cmd.idempotencyKey)),
        ledger.load(),
      ]);
      assert(stored === null && after.revision === 0, 'a rejected command left data behind');
      await store.close();
    },
  ],
];

/** Runs every case on a fresh database named `${prefix}-${index}`; never throws. */
export async function runConformance(
  open: OpenStore,
  prefix: string,
): Promise<ConformanceResult[]> {
  const results: ConformanceResult[] = [];
  for (const [index, [name, run]] of CASES.entries()) {
    try {
      await run(open, `${prefix}-${String(index)}`);
      results.push({ name, ok: true });
    } catch (error) {
      results.push({
        name,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}
