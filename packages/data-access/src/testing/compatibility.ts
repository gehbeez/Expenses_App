// Forward compatibility conformance (ADR-018, EP-034). Stored data is changed directly, as a
// newer app or sync would write it, then the current code must keep balances right and lose
// nothing. Framework-free, like conformance.ts: runs on SQLite under Vitest and on IndexedDB
// in browser pages.
import { HELD_IDS_META, type Transaction } from '@expense-planner/contracts';
import { walletBalance } from '@expense-planner/domain';
import { LedgerStore } from '../ledgerStore.ts';
import {
  RecordLinkRepository,
  TransactionRepository,
  WalletRepository,
} from '../repositories/index.ts';
import type { RepositoryContext } from '../repositories/index.ts';
import { StoreError, type LocalStore, type TableName } from '../store.ts';
import type { ConformanceResult, OpenStore } from './conformance.ts';

/** Adapter hook: direct access to stored data. The store must be closed while it is used. */
export interface RawAccess {
  replaceRecord(name: string, table: TableName, record: object): Promise<void>;
  appendEntry(name: string, entry: object): Promise<void>;
  makeNewer(name: string): Promise<void>;
}

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OWNER = uuid(0xa0);
const NOW = '2026-11-05T09:00:00.000Z';
const WHEN = {
  occurredAt: '2026-11-04T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-04',
};
const FUTURE_FIELD = { addedByNewerApp: { kept: true } };

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function failsWith(work: () => Promise<unknown>, code: string): Promise<void> {
  try {
    await work();
  } catch (error) {
    check(
      error instanceof StoreError && error.code === code,
      `expected ${code}, got ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  throw new Error(`expected ${code}, but it succeeded`);
}

function repos(store: LocalStore, start: number) {
  let next = start;
  const ids = { newId: () => uuid(next++) };
  const ctx: RepositoryContext = { ownerId: OWNER, deviceId: uuid(0xd0), ids, now: () => NOW };
  const ledger = new LedgerStore(store, OWNER, ids);
  return {
    ledger,
    wallets: new WalletRepository(store, ledger, ctx),
    transactions: new TransactionRepository(store, ledger, ctx),
    links: new RecordLinkRepository(store, ctx),
  };
}

const expense = (n: number, walletId: string, amountMinor: number) => ({
  transactionId: uuid(n),
  kind: 'expense' as const,
  walletId,
  categoryId: null,
  amountMinor,
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  ...WHEN,
});

const newWallet = (name: string, openingMinor: number) => ({
  name,
  currency: 'SAR' as const,
  type: 'cash' as const,
  icon: null,
  openingMinor,
  ...WHEN,
});

/** A wallet of 10,000 and an expense of 2,500, ready for the store to be closed. */
async function walletAndExpense(open: OpenStore, db: string, start: number) {
  const store = await open(db);
  const { wallets, transactions } = repos(store, start);
  const wallet = await wallets.create(newWallet('Cash', 10000), uuid(start + 0xf00));
  const recorded = await transactions.record(
    expense(start + 0x200, wallet.id, 2500),
    uuid(start + 0xf01),
  );
  await store.close();
  return { wallet, recorded };
}

async function balanceAndEntries(store: LocalStore, walletId: string) {
  const { state } = await new LedgerStore(store, OWNER, { newId: () => uuid(0) }).load();
  return { balance: walletBalance(state.entries, walletId), entries: state.entries.length };
}

type Case = (open: OpenStore, db: string, raw: RawAccess) => Promise<void>;

const CASES: [string, Case][] = [
  [
    'FC-01: a ledger entry of an unknown type still counts in the balance',
    async (open, db, raw) => {
      const { wallet } = await walletAndExpense(open, db, 0x1000);
      const entry = {
        id: uuid(0x1f00),
        ownerId: OWNER,
        createdAt: NOW,
        schemaVersion: 9,
        deviceId: uuid(0xd1),
        ...WHEN,
        walletId: wallet.id,
        deltaMinor: -1500,
        currency: 'SAR',
        entryType: 'ENTRY_FROM_THE_FUTURE',
        sourceType: 'sourceFromTheFuture',
        sourceId: uuid(0x1f01),
        reversesEntryId: null,
        affectsBalance: true,
        inReports: false,
      };
      await raw.appendEntry(db, entry);
      await raw.appendEntry(db, {
        ...entry,
        id: uuid(0x1f02),
        deltaMinor: -999,
        affectsBalance: false,
      });
      const store = await open(db);
      const { balance, entries } = await balanceAndEntries(store, wallet.id);
      check(balance === 10000 - 2500 - 1500, `balance ${String(balance)}`);
      check(entries === 4, `entries ${String(entries)}`);
      // New postings still work beside it, and the entry is not touched.
      const { transactions } = repos(store, 0x1100);
      await transactions.record(expense(0x1210, wallet.id, 100), uuid(0x1300));
      const after = await balanceAndEntries(store, wallet.id);
      check(after.balance === 5900 && after.entries === 5, 'posting beside an unknown entry');
      await store.close();
    },
  ],
  [
    'FC-03: unknown fields survive an edit and a void through the ledger',
    async (open, db, raw) => {
      const { wallet, recorded } = await walletAndExpense(open, db, 0x2000);
      await raw.replaceRecord(db, 'transactions', { ...recorded, ...FUTURE_FIELD });
      const store = await open(db);
      const { wallets, transactions } = repos(store, 0x2100);
      const revised = await transactions.revise(
        { ...expense(0x2200, wallet.id, 3000), note: 'edited' },
        0,
        uuid(0x2300),
      );
      check(revised.amountMinor === 3000 && revised.note === 'edited', 'edit applied');
      check('addedByNewerApp' in revised, 'unknown field kept by an edit');
      const voided = await transactions.void(recorded.id, 1, uuid(0x2301));
      check(voided.status === 'void' && 'addedByNewerApp' in voided, 'kept by a void');
      check(
        JSON.stringify((voided as Transaction & typeof FUTURE_FIELD).addedByNewerApp) ===
          JSON.stringify(FUTURE_FIELD.addedByNewerApp),
        'value unchanged',
      );
      const { balance } = await balanceAndEntries(store, wallet.id);
      check(balance === 10000, `balance ${String(balance)}`);
      check((await wallets.get(wallet.id))?.name === 'Cash', 'wallet untouched');
      await store.close();
    },
  ],
  [
    'FC-03: unknown fields survive a repository update',
    async (open, db, raw) => {
      const { wallet } = await walletAndExpense(open, db, 0x2800);
      await raw.replaceRecord(db, 'wallets', { ...wallet, ...FUTURE_FIELD });
      const store = await open(db);
      const { wallets } = repos(store, 0x2900);
      const renamed = await wallets.update(wallet.id, { name: 'Pocket' }, wallet.version);
      const reread = await wallets.get(wallet.id);
      check(renamed.name === 'Pocket' && reread?.name === 'Pocket', 'rename applied');
      check(reread !== null && 'addedByNewerApp' in reread, 'unknown field kept');
      await store.close();
    },
  ],
  [
    'FC-04: a record with a newer schema version can be read but not changed',
    async (open, db, raw) => {
      const { wallet, recorded } = await walletAndExpense(open, db, 0x3000);
      const newer = { ...recorded, schemaVersion: 99, note: 'from a newer app' };
      await raw.replaceRecord(db, 'transactions', newer);
      const store = await open(db);
      const { transactions } = repos(store, 0x3100);
      const before = await balanceAndEntries(store, wallet.id);
      await failsWith(() => transactions.void(recorded.id, 0, uuid(0x3300)), 'UPGRADE_REQUIRED');
      await failsWith(
        () => transactions.revise(expense(0x3200, wallet.id, 9), 0, uuid(0x3301)),
        'UPGRADE_REQUIRED',
      );
      const reread = await transactions.get(recorded.id);
      check(reread?.note === 'from a newer app' && reread.status === 'posted', 'record unchanged');
      const after = await balanceAndEntries(store, wallet.id);
      check(
        after.balance === before.balance && after.entries === before.entries,
        'a blocked write posted something',
      );
      await store.close();
    },
  ],
  [
    'FC-05: a stored value this app does not know makes the record read-only',
    async (open, db, raw) => {
      const { wallet } = await walletAndExpense(open, db, 0x4000);
      await raw.replaceRecord(db, 'wallets', { ...wallet, type: 'typeFromTheFuture' });
      const store = await open(db);
      const { wallets, transactions } = repos(store, 0x4100);
      const reread = await wallets.get(wallet.id);
      check((reread?.type as string) === 'typeFromTheFuture', 'readable');
      await failsWith(
        () => wallets.update(wallet.id, { name: 'Renamed' }, wallet.version),
        'UPGRADE_REQUIRED',
      );
      check((await wallets.get(wallet.id))?.name === 'Cash', 'not renamed');
      // The wallet record is not written by a posting, so money still works.
      await transactions.record(expense(0x4210, wallet.id, 100), uuid(0x4300));
      const { balance } = await balanceAndEntries(store, wallet.id);
      check(balance === 7400, `balance ${String(balance)}`);
      await store.close();
    },
  ],
  [
    'FC-06: this app still cannot write a field it does not know',
    async (open, db) => {
      const { recorded } = await walletAndExpense(open, db, 0x5000);
      const store = await open(db);
      const unknown = { ...recorded, version: 1, ...FUTURE_FIELD } as Transaction;
      await failsWith(
        () => store.transaction((tx) => tx.put('transactions', unknown, 0)),
        'VALIDATION_ERROR',
      );
      const fresh = { ...recorded, id: uuid(0x5f00), version: 0, ...FUTURE_FIELD } as Transaction;
      await failsWith(
        () => store.transaction((tx) => tx.put('transactions', fresh, null)),
        'VALIDATION_ERROR',
      );
      await failsWith(
        () =>
          store.transaction((tx) =>
            tx.put('transactions', { ...recorded, version: 1, schemaVersion: 99 }, 0),
          ),
        'UPGRADE_REQUIRED',
      );
      await store.close();
    },
  ],
  [
    'FC-07: a database newer than this app is refused, every time',
    async (open, db, raw) => {
      const { wallet } = await walletAndExpense(open, db, 0x6000);
      check(wallet.name === 'Cash', 'set up');
      await raw.makeNewer(db);
      await failsWith(() => open(db), 'UPGRADE_REQUIRED');
      await failsWith(() => open(db), 'UPGRADE_REQUIRED');
    },
  ],
  [
    'FC-12: a retry after a blocked write is not treated as already done',
    async (open, db, raw) => {
      const { wallet, recorded } = await walletAndExpense(open, db, 0x7000);
      await raw.replaceRecord(db, 'transactions', { ...recorded, schemaVersion: 99 });
      const key = uuid(0x7300);
      const store = await open(db);
      const { transactions } = repos(store, 0x7100);
      await failsWith(() => transactions.void(recorded.id, 0, key), 'UPGRADE_REQUIRED');
      const command = await store.transaction((tx) => tx.getCommand(key));
      check(command === null, 'a blocked command was recorded as processed');
      await failsWith(() => transactions.void(recorded.id, 0, key), 'UPGRADE_REQUIRED');
      const { balance, entries } = await balanceAndEntries(store, wallet.id);
      check(balance === 7500 && entries === 2, `posted ${String(entries)} entries`);
      await store.close();
    },
  ],
  [
    'FC-13: annotate keeps unknown fields, and a newer record stays read-only (ADR-020)',
    async (open, db, raw) => {
      const { wallet, recorded } = await walletAndExpense(open, db, 0x8000);
      await raw.replaceRecord(db, 'transactions', { ...recorded, ...FUTURE_FIELD });
      let store = await open(db);
      const { transactions } = repos(store, 0x8100);
      const annotation = {
        transactionId: recorded.id,
        categoryId: recorded.categoryId,
        note: 'changed',
        priority: recorded.priority,
      };
      const saved = await transactions.annotate(annotation, 0, uuid(0x8200));
      check(saved.note === 'changed', 'the note changed');
      check('addedByNewerApp' in saved, 'annotate dropped a field from a newer app');
      await store.close();

      await raw.replaceRecord(db, 'transactions', { ...saved, schemaVersion: 99 });
      store = await open(db);
      const later = repos(store, 0x8300);
      await failsWith(
        () => later.transactions.annotate({ ...annotation, note: 'x' }, 1, uuid(0x8201)),
        'UPGRADE_REQUIRED',
      );
      check((await later.transactions.get(recorded.id))?.note === 'changed', 'read-only record');
      const { balance } = await balanceAndEntries(store, wallet.id);
      check(balance === 7500, 'the balance moved');
      await store.close();
    },
  ],
  [
    'FC-14: a stored link of an unknown type is kept and read-only (ADR-018, ADR-020)',
    async (open, db, raw) => {
      let store = await open(db);
      const { links } = repos(store, 0x8400);
      const input = {
        sourceType: 'transaction',
        sourceId: uuid(0x8500),
        linkType: 'forEvent',
        targetType: 'event',
        targetId: uuid(0x8501),
        shareBp: null,
        shareMinor: null,
      };
      const known = await links.link(input);
      await store.close();

      const newer = {
        ...known,
        linkType: 'fromTheFuture',
        targetType: 'moonBase',
        ...FUTURE_FIELD,
      };
      await raw.replaceRecord(db, 'record_links', newer);
      store = await open(db);
      const later = repos(store, 0x8600);
      const listed = await later.links.listBySource(input.sourceId);
      check(listed.length === 1 && listed[0]?.linkType === 'fromTheFuture', 'it is still listed');
      check('addedByNewerApp' in (listed[0] as object), 'its unknown field is kept');
      await failsWith(() => later.links.unlink(known.id), 'UPGRADE_REQUIRED');
      const after = await later.links.listBySource(input.sourceId);
      check(after[0]?.deletedAt === null && after[0]?.version === 0, 'it was not changed');
      await store.close();
    },
  ],
  [
    'FC-15 (ADR-051, G1): a received record keeps fields this app does not know',
    async (open, db) => {
      const { wallet, recorded } = await walletAndExpense(open, db, 0x9000);
      const store = await open(db);
      // What a pull from a newer app writes: same schema version, one field more.
      const pulled = { ...recorded, version: 1, note: 'pulled', ...FUTURE_FIELD } as Transaction;
      await store.transaction((tx) => tx.put('transactions', pulled, 0, { received: true }));
      const { transactions } = repos(store, 0x9100);
      const reread = await transactions.get(recorded.id);
      check(reread?.note === 'pulled' && 'addedByNewerApp' in reread, 'stored with the field');
      // A known-field edit keeps it, unchanged.
      const saved = await transactions.annotate(
        { transactionId: recorded.id, categoryId: null, note: 'mine', priority: null },
        1,
        uuid(0x9200),
      );
      check(
        JSON.stringify((saved as Transaction & typeof FUTURE_FIELD).addedByNewerApp) ===
          JSON.stringify(FUTURE_FIELD.addedByNewerApp),
        'the edit changed or dropped the field',
      );
      // What the app knows must still be valid, and a newer version is still refused.
      await failsWith(
        () =>
          store.transaction((tx) =>
            tx.put('transactions', { ...saved, version: 3, amountMinor: -5 }, 2, {
              received: true,
            }),
          ),
        'VALIDATION_ERROR',
      );
      await failsWith(
        () =>
          store.transaction((tx) =>
            tx.put('transactions', { ...saved, version: 3, schemaVersion: 99 }, 2, {
              received: true,
            }),
          ),
        'UPGRADE_REQUIRED',
      );
      const { balance } = await balanceAndEntries(store, wallet.id);
      check(balance === 7500, `balance ${String(balance)}`);
      await store.close();
    },
  ],
  [
    'FC-16 (ADR-051, G2): a pulled revision keeps unknown fields; a local one stays strict',
    async (open, db) => {
      const store = await open(db);
      const revision = {
        id: uuid(0x9400),
        ownerId: OWNER,
        createdAt: NOW,
        schemaVersion: 1,
        deviceId: uuid(0xd0),
        recordType: 'transaction',
        recordId: uuid(0x9401),
        version: 1,
        earlier: { note: 'before' },
      };
      await failsWith(
        () =>
          store.transaction((tx) =>
            tx.appendRevisions([{ ...revision, ...FUTURE_FIELD } as never]),
          ),
        'VALIDATION_ERROR',
      );
      await store.transaction((tx) =>
        tx.appendRevisions([{ ...revision, ...FUTURE_FIELD } as never], { pulled: true }),
      );
      const [kept] = await store.transaction((tx) =>
        tx.listRevisions({ ownerId: OWNER, recordId: revision.recordId }),
      );
      check(kept !== undefined && 'addedByNewerApp' in kept, 'the pulled revision lost its field');
      await store.close();
    },
  ],
  [
    'FC-17 (ADR-051, G3): a record held for a newer version, and what depends on it, is read-only',
    async (open, db) => {
      const { wallet, recorded } = await walletAndExpense(open, db, 0x9800);
      const store = await open(db);
      await store.transaction((tx) => tx.setMeta(HELD_IDS_META, JSON.stringify([recorded.id])));
      const { transactions, links } = repos(store, 0x9900);
      const before = await balanceAndEntries(store, wallet.id);
      await failsWith(() => transactions.void(recorded.id, 0, uuid(0x9a00)), 'UPGRADE_REQUIRED');
      await failsWith(
        () =>
          transactions.annotate(
            { transactionId: recorded.id, categoryId: null, note: 'x', priority: null },
            0,
            uuid(0x9a01),
          ),
        'UPGRADE_REQUIRED',
      );
      // Indirectly, through a record that names it.
      await failsWith(
        () =>
          links.link({
            sourceType: 'transaction',
            sourceId: recorded.id,
            linkType: 'forEvent',
            targetType: 'event',
            targetId: uuid(0x9a02),
            shareBp: null,
            shareMinor: null,
          }),
        'UPGRADE_REQUIRED',
      );
      const after = await balanceAndEntries(store, wallet.id);
      check(
        after.balance === before.balance && after.entries === before.entries,
        'a refused write posted something',
      );
      check((await transactions.get(recorded.id))?.status === 'posted', 'record changed');
      // Other records still work, and the newer copy itself can still be stored.
      await transactions.record(expense(0x9b00, wallet.id, 100), uuid(0x9b01));
      await store.transaction((tx) =>
        tx.put('transactions', { ...recorded, version: 1, note: 'newer' }, 0, { received: true }),
      );
      check((await transactions.get(recorded.id))?.note === 'newer', 'the newer copy was refused');
      await store.close();
    },
  ],
  [
    'FC-18 (ADR-051, G5): a restore keeps fields this app does not know',
    async (open, db) => {
      const { wallet, recorded } = await walletAndExpense(open, db, 0x9c00);
      let store = await open(db);
      const snapshot = await store.snapshot();
      await store.close();
      const records = {
        ...snapshot.records,
        transactions: snapshot.records.transactions.map((t) =>
          t.id === recorded.id ? { ...t, ...FUTURE_FIELD } : t,
        ),
        wallets: snapshot.records.wallets.map((w) => ({ ...w, ...FUTURE_FIELD })),
      };
      store = await open(db);
      await store.replaceAll({ ...snapshot, records });
      const { transactions, wallets } = repos(store, 0x9d00);
      const t = await transactions.get(recorded.id);
      const w = await wallets.get(wallet.id);
      check(t !== null && 'addedByNewerApp' in t, 'the transaction lost its field');
      check(w !== null && 'addedByNewerApp' in w, 'the wallet lost its field');
      const { balance } = await balanceAndEntries(store, wallet.id);
      check(balance === 7500, `balance ${String(balance)}`);
      await store.close();
    },
  ],
];

/** Runs every case on a fresh database named `${prefix}-${index}`; never throws. */
export async function runCompatibilityConformance(
  open: OpenStore,
  prefix: string,
  raw: RawAccess,
): Promise<ConformanceResult[]> {
  const results: ConformanceResult[] = [];
  for (const [index, [name, run]] of CASES.entries()) {
    try {
      await run(open, `${prefix}-${String(index)}`, raw);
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
