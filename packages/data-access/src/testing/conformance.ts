// Adapter conformance suite (EP-005). Framework-free so the same cases run under Vitest
// (SQLite on Node), in browser pages (IndexedDB via Playwright) and in the Android app
// (expo-sqlite with SQLCipher). Every LocalStore implementation must pass all cases.
import {
  CategorySchema,
  DEFAULT_CATEGORIES,
  ProfileSchema,
  WalletSchema,
  type LedgerCommand,
  type Wallet,
} from '@expense-planner/contracts';
import { walletBalance, walletTotals, type IdGenerator } from '@expense-planner/domain';
import { LedgerStore, TRANSACTIONS_SINCE_EXPORT } from '../ledgerStore.ts';
import {
  CategoryRepository,
  ProfileRepository,
  WalletRepository,
  categoryDisplayName,
} from '../repositories/index.ts';
import type { RepositoryContext } from '../repositories/index.ts';
import { StoreError, readAll, type LocalStore } from '../store.ts';

export interface ConformanceResult {
  name: string;
  ok: boolean;
  error?: string;
}

/** Opens (or reopens) the store with this database name. */
export type OpenStore = (name: string) => Promise<LocalStore>;

/** v1-era records as an EP-005 build stored them, before the EP-007 fields existed. */
export interface V1Records {
  wallets: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  /** Profiles as written before EP-008 added the optional name. */
  profile?: Record<string, unknown>[];
}

/** Adapter hook: writes v1 records into a new database at schema v1, the old way. */
export type WriteV1Records = (name: string, records: V1Records) => Promise<void>;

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

type Case = (open: OpenStore, db: string, writeV1: WriteV1Records) => Promise<void>;

function repos(store: LocalStore, start: number) {
  const ctx: RepositoryContext = {
    ownerId: OWNER,
    deviceId: DEVICE,
    ids: idsFrom(start),
    now: () => NOW,
  };
  const ledger = new LedgerStore(store, OWNER, idsFrom(start + 0x10000));
  return {
    ledger,
    wallets: new WalletRepository(store, ledger, ctx),
    categories: new CategoryRepository(store, ctx),
    profile: new ProfileRepository(store, ctx),
  };
}

const newProfile = {
  name: ' Sara ',
  locale: 'ar' as const,
  baseCurrency: 'SAR' as const,
  timeZone: 'Asia/Riyadh',
};

const newWallet = (name: string, openingMinor = 0) => ({
  name,
  currency: 'SAR' as const,
  type: 'cash' as const,
  icon: null,
  openingMinor,
  ...WHEN,
});

async function rejectsAny(work: () => Promise<unknown>, code: string): Promise<void> {
  return rejectsWith(work, code);
}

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
  [
    'wallets: create posts the OPENING entry atomically; currency is fixed',
    async (open, db) => {
      const store = await open(db);
      const { wallets, ledger } = repos(store, 0x1000);
      const cash = await wallets.create(newWallet('Cash', 20000));
      const bank = await wallets.create(newWallet('Bank'));
      const loaded = await ledger.load();
      assert(walletBalance(loaded.state.entries, cash.id) === 20000, 'opening not posted');
      const openings = loaded.state.entries.filter((e) => e.entryType === 'OPENING');
      assert(openings.length === 2, `expected 2 OPENING entries, got ${openings.length}`);
      assert(cash.sortOrder === 0 && bank.sortOrder === 1, 'new wallets not appended in order');
      const listed = (await wallets.list()).map((w) => w.name);
      assert(JSON.stringify(listed) === '["Cash","Bank"]', `list order ${JSON.stringify(listed)}`);
      const renamed = await wallets.update(cash.id, { name: ' Wallet ', type: 'bank' }, 0);
      assert(renamed.name === 'Wallet' && renamed.currency === 'SAR', 'update changed currency');
      assert(WalletSchema.safeParse(renamed).success, 'updated wallet is invalid');
      await rejectsAny(() => wallets.update(cash.id, { name: 'X' }, 0), 'VERSION_CONFLICT');
      await rejectsAny(() => wallets.create(newWallet('')), 'VALIDATION_ERROR');
      assert((await wallets.list()).length === 2, 'a rejected create left a wallet behind');
      await store.close();
    },
  ],
  [
    'wallets: archive blocks postings, unarchive restores them, reorder sticks',
    async (open, db) => {
      const store = await open(db);
      const { wallets, ledger } = repos(store, 0x2000);
      const a = await wallets.create(newWallet('A', 10000));
      const b = await wallets.create(newWallet('B'));
      const loaded = await ledger.load();
      await wallets.archive(a.id, 0);
      const spend = command('transaction.record', {
        transactionId: uuid(0xb01),
        kind: 'expense',
        walletId: a.id,
        categoryId: null,
        amountMinor: 100,
        note: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
      });
      const onArchived = await ledger.apply(loaded, spend);
      assert(onArchived.status === 'rejected', 'a stale ledger posted to an archived wallet');
      assert((await wallets.list()).length === 1, 'archived wallet still listed');
      assert((await wallets.list({ includeArchived: true })).length === 2, 'archived wallet lost');
      await wallets.unarchive(a.id, 1);
      const posted = await ledger.apply(await ledger.load(), spend);
      assert(posted.status === 'committed', 'posting after unarchive failed');
      await wallets.reorder([b.id, a.id]);
      const order = (await wallets.list()).map((w) => w.name).join(',');
      assert(order === 'B,A', `order after reorder is ${order}`);
      await rejectsAny(() => wallets.reorder([b.id]), 'VALIDATION_ERROR');
      await store.close();
    },
  ],
  [
    'wallets: delete only without transactions; deleted wallets leave lists and totals; restore undoes it',
    async (open, db) => {
      const store = await open(db);
      const { wallets, ledger } = repos(store, 0x3000);
      const used = await wallets.create(newWallet('Used', 5000));
      const spare = await wallets.create(newWallet('Spare', 7000));
      const spend = command('transaction.record', {
        transactionId: uuid(0xc01),
        kind: 'expense',
        walletId: used.id,
        categoryId: null,
        amountMinor: 1000,
        note: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
      });
      await ledger.apply(await ledger.load(), spend);
      await rejectsAny(() => wallets.delete(used.id, 0), 'VALIDATION_ERROR');
      const before = await ledger.load();
      const totalBefore = walletTotals(before.state.wallets.values(), before.state.entries).get(
        'SAR',
      );
      assert(totalBefore === 11000, `total before delete is ${String(totalBefore)}`);
      await wallets.delete(spare.id, 0);
      assert((await wallets.get(spare.id)) === null, 'deleted wallet still readable');
      assert((await wallets.list({ includeArchived: true })).length === 1, 'deleted wallet listed');
      const after = await ledger.load();
      const totalAfter = walletTotals(after.state.wallets.values(), after.state.entries).get('SAR');
      assert(totalAfter === 4000, `total after delete is ${String(totalAfter)}, expected 4000`);
      const kept = await store.transaction((tx) => tx.get('wallets', spare.id));
      assert(kept?.deletedAt === NOW, 'delete was physical, not a tombstone');
      assert(
        after.state.entries.some((e) => e.walletId === spare.id),
        "the deleted wallet's ledger entries were removed",
      );
      const deleted = await wallets.listDeleted();
      assert(
        deleted.length === 1 && deleted[0]?.id === spare.id,
        'deleted wallet not listed for restore',
      );
      await rejectsAny(() => wallets.restore(used.id, 0), 'VALIDATION_ERROR');
      await rejectsAny(() => wallets.restore(spare.id, 0), 'VERSION_CONFLICT');
      const restored = await wallets.restore(spare.id, 1);
      assert(
        restored.deletedAt === null && restored.version === 2,
        'restore did not clear the tombstone',
      );
      assert(restored.sortOrder === 1, `restored wallet should be last, got ${restored.sortOrder}`);
      assert((await wallets.list()).length === 2, 'restored wallet not listed');
      assert((await wallets.listDeleted()).length === 0, 'restored wallet still listed as deleted');
      const back = await ledger.load();
      const totalBack = walletTotals(back.state.wallets.values(), back.state.entries).get('SAR');
      assert(totalBack === 11000, `total after restore is ${String(totalBack)}, expected 11000`);
      const income = command('transaction.record', {
        transactionId: uuid(0xc02),
        kind: 'income',
        walletId: spare.id,
        categoryId: null,
        amountMinor: 300,
        note: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
      });
      const posted = await ledger.apply(back, income);
      assert(posted.status === 'committed', 'a restored wallet does not accept postings');
      await store.close();
    },
  ],
  [
    'categories: defaults seed once, follow the language, and keep user renames',
    async (open, db) => {
      const store = await open(db);
      const { categories } = repos(store, 0x4000);
      assert((await categories.seedDefaults()) === 21, 'expected 21 default categories');
      assert((await categories.seedDefaults()) === 0, 'seeding twice added categories');
      const expense = await categories.list({ kind: 'expense' });
      const income = await categories.list({ kind: 'income' });
      assert(expense.length === 16 && income.length === 5, 'wrong default counts');
      const salary = income.find((c) => c.seedKey === 'salary');
      assert(salary !== undefined, 'salary category missing');
      assert(categoryDisplayName(salary, 'en') === 'Salary', 'English label wrong');
      assert(categoryDisplayName(salary, 'ar') === 'الراتب', 'Arabic label wrong');
      const renamed = await categories.update(salary.id, { name: 'Pay' }, 0);
      assert(categoryDisplayName(renamed, 'ar') === 'Pay', 'a rename did not stick');
      await categories.delete(renamed.id, 1);
      assert((await categories.seedDefaults()) === 0, 'a deleted built-in came back');
      await store.close();
    },
  ],
  [
    'categories: names unique per kind; parents same kind and never cyclic',
    async (open, db) => {
      const store = await open(db);
      const { categories } = repos(store, 0x5000);
      await categories.seedDefaults();
      await rejectsAny(
        () => categories.create({ kind: 'expense', name: ' groceries ' }),
        'VALIDATION_ERROR',
      );
      await rejectsAny(
        () => categories.create({ kind: 'expense', name: 'البقالة' }),
        'VALIDATION_ERROR',
      );
      const pets = await categories.create({ kind: 'expense', name: 'Pets' });
      const sameNameIncome = await categories.create({ kind: 'income', name: 'Pets' });
      assert(sameNameIncome.kind === 'income', 'the same name in another kind was refused');
      const food = await categories.create({
        kind: 'expense',
        name: 'Pet food',
        parentId: pets.id,
      });
      await rejectsAny(
        () => categories.update(pets.id, { parentId: food.id }, 0),
        'VALIDATION_ERROR',
      );
      await rejectsAny(
        () => categories.create({ kind: 'expense', name: 'Vet', parentId: sameNameIncome.id }),
        'VALIDATION_ERROR',
      );
      assert(CategorySchema.safeParse(food).success, 'child category is invalid');
      await store.close();
    },
  ],
  [
    'categories: in-use categories cannot be deleted; archived ones stay readable',
    async (open, db) => {
      const store = await open(db);
      const { categories, wallets, ledger } = repos(store, 0x6000);
      const wallet = await wallets.create(newWallet('Cash', 10000));
      const gym = await categories.create({ kind: 'expense', name: 'Gym' });
      const unused = await categories.create({ kind: 'expense', name: 'Unused' });
      const spend = command('transaction.record', {
        transactionId: uuid(0xd01),
        kind: 'expense',
        walletId: wallet.id,
        categoryId: gym.id,
        amountMinor: 500,
        note: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
      });
      await ledger.apply(await ledger.load(), spend);
      await rejectsAny(() => categories.delete(gym.id, 0), 'VALIDATION_ERROR');
      await categories.archive(gym.id, 0);
      assert(!(await categories.list()).some((c) => c.id === gym.id), 'archived category listed');
      assert((await categories.get(gym.id))?.name === 'Gym', 'archived category not readable');
      await categories.delete(unused.id, 0);
      assert((await categories.get(unused.id)) === null, 'deleted category still readable');
      await store.close();
    },
  ],
  [
    'migration: v1 wallets and categories are upgraded to v2 with nothing lost',
    async (open, db, writeV1) => {
      const v1 = {
        ownerId: OWNER,
        createdAt: NOW,
        updatedAt: NOW,
        schemaVersion: 1,
        version: 3,
        deletedAt: null,
        deviceId: DEVICE,
      };
      await writeV1(db, {
        wallets: [
          { ...v1, id: uuid(0xe02), name: 'Second', currency: 'USD', archivedAt: null },
          { ...v1, id: uuid(0xe01), name: 'First', currency: 'SAR', archivedAt: NOW },
        ],
        categories: [
          {
            ...v1,
            id: uuid(0xe11),
            kind: 'expense',
            name: 'Food',
            parentId: null,
            icon: 'x',
            archivedAt: null,
          },
          {
            ...v1,
            id: uuid(0xe12),
            kind: 'expense',
            name: 'Snacks',
            parentId: uuid(0xe11),
            icon: null,
            archivedAt: null,
          },
          {
            ...v1,
            id: uuid(0xe13),
            kind: 'income',
            name: 'Pay',
            parentId: null,
            icon: null,
            archivedAt: null,
          },
        ],
      });
      const store = await open(db);
      const { wallets, categories } = repos(store, 0x7000);
      const all = await wallets.list({ includeArchived: true });
      assert(all.length === 2, `expected 2 wallets after migration, got ${all.length}`);
      for (const w of all) {
        assert(WalletSchema.safeParse(w).success, `wallet ${w.name} is not valid v2`);
        assert(
          w.schemaVersion === 2 && w.version === 3 && w.type === 'other',
          'wallet not upgraded',
        );
      }
      const first = all.find((w) => w.name === 'First');
      assert(first?.sortOrder === 0 && first.archivedAt === NOW, 'wallet data or order lost');
      const cats = await categories.list();
      assert(cats.length === 3, `expected 3 categories, got ${cats.length}`);
      for (const c of cats)
        assert(CategorySchema.safeParse(c).success, `category ${String(c.name)} invalid`);
      const snacks = cats.find((c) => c.name === 'Snacks');
      assert(snacks?.parentId === uuid(0xe11) && snacks.sortOrder === 1, 'category data lost');
      assert(cats.find((c) => c.name === 'Pay')?.sortOrder === 0, 'sort order not per kind');
      const raw = await store.transaction((tx) => readAll(tx, 'wallets', OWNER));
      assert(raw.length === 2, 'records were dropped');
      await store.close();
    },
  ],
  [
    'wallets: adjust and correct the opening; history keeps corrections at the opening date',
    async (open, db) => {
      const store = await open(db);
      const { wallets } = repos(store, 0x9000);
      const cash = await wallets.create(newWallet('Cash', 100000));
      const later = {
        occurredAt: '2026-11-02T08:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-02',
      };
      const key = uuid(0x9100);
      assert((await wallets.adjustBalance(cash.id, 90000, later, key)) === 90000, 'adjusted');
      assert((await wallets.adjustBalance(cash.id, 90000, later, key)) === 90000, 'replay');
      const corrected = await wallets.correctOpening(cash.id, 120000, uuid(0x9101));
      assert(corrected === 110000, `balance after correction: ${corrected}`);
      await rejectsWith(() => wallets.correctOpening(uuid(0x9fff), 1, uuid(0x9102)), 'NOT_FOUND');
      await store.close();

      const reopened = await open(db);
      const history = await repos(reopened, 0x9200).wallets.entries(cash.id);
      assert(
        history
          .map((e) => `${e.entryType}:${e.adjustmentKind ?? '-'}:${e.deltaMinor}`)
          .join(' ') ===
          'OPENING:-:100000 ADJUSTMENT:openingCorrection:20000 ADJUSTMENT:reconcile:-10000',
        `history order: ${history.map((e) => e.entryType + ':' + String(e.deltaMinor)).join(' ')}`,
      );
      assert(history[1]?.occurredAt === WHEN.occurredAt, 'correction dated at the opening');
      assert(
        walletBalance(history, cash.id) === 110000,
        'history sums to the balance (EP-009 done-when)',
      );
      await reopened.close();
    },
  ],
  [
    'wallets: a retry later in time (new issuedAt) posts nothing more',
    async (open, db) => {
      const store = await open(db);
      let tick = 0;
      const ctx: RepositoryContext = {
        ownerId: OWNER,
        deviceId: DEVICE,
        ids: idsFrom(0x9600),
        now: () => `2026-11-02T09:00:0${String(tick++ % 10)}.000Z`,
      };
      const wallets = new WalletRepository(
        store,
        new LedgerStore(store, OWNER, idsFrom(0x9700)),
        ctx,
      );
      const createKey = uuid(0x9800);
      const cash = await wallets.create(newWallet('Cash', 1000), createKey);
      assert((await wallets.create(newWallet('Cash', 1000), createKey)).id === cash.id, 'create');
      const adjustKey = uuid(0x9801);
      await wallets.adjustBalance(cash.id, 700, WHEN, adjustKey);
      assert((await wallets.adjustBalance(cash.id, 700, WHEN, adjustKey)) === 700, 'adjust');
      const correctKey = uuid(0x9802);
      await wallets.correctOpening(cash.id, 1500, correctKey);
      assert((await wallets.correctOpening(cash.id, 1500, correctKey)) === 1200, 'correct');
      const kinds = (await wallets.entries(cash.id)).map((e) => e.entryType);
      assert(kinds.join() === 'OPENING,ADJUSTMENT,ADJUSTMENT', `entries: ${kinds.join()}`);
      await store.close();
    },
  ],
  [
    'wallets: a repeated create with the same key returns the first wallet',
    async (open, db) => {
      const store = await open(db);
      const { wallets } = repos(store, 0x9300);
      const key = uuid(0x9400);
      const first = await wallets.create(newWallet('Bank', 500), key);
      const second = await repos(store, 0x9500).wallets.create(newWallet('Bank', 500), key);
      assert(second.id === first.id, 'same wallet');
      assert((await wallets.list()).length === 1, 'one wallet');
      await store.close();
    },
  ],
  [
    'profile: created with the built-in categories in one transaction, only once',
    async (open, db) => {
      const store = await open(db);
      const { profile, categories } = repos(store, 0x8000);
      assert((await profile.get()) === null, 'new database has no profile');
      await rejectsWith(
        () => profile.createWithDefaults({ ...newProfile, timeZone: 'Mars/Olympus' }),
        'VALIDATION_ERROR',
      );
      assert((await categories.list()).length === 0, 'failed create left categories behind');

      const first = await profile.createWithDefaults(newProfile);
      assert(first.created && first.profile.id === OWNER, 'profile id is the owner id');
      assert(first.profile.name === 'Sara', 'name is trimmed');
      assert(ProfileSchema.safeParse(first.profile).success, 'profile is valid');
      const seeded = await categories.list();
      assert(
        seeded.length === DEFAULT_CATEGORIES.length,
        `expected all built-ins, got ${seeded.length}`,
      );

      const again = await repos(store, 0x8100).profile.createWithDefaults({
        ...newProfile,
        name: 'Other',
      });
      assert(!again.created && again.profile.name === 'Sara', 'retry must not overwrite');
      assert((await categories.list()).length === DEFAULT_CATEGORIES.length, 'no duplicates');
      await store.close();

      const reopened = await open(db);
      assert((await repos(reopened, 0x8200).profile.get())?.locale === 'ar', 'profile persisted');
      await reopened.close();
    },
  ],
  [
    'profile: update checks the version and keeps the other fields',
    async (open, db) => {
      const store = await open(db);
      const { profile } = repos(store, 0x8300);
      await rejectsWith(() => profile.update({ locale: 'en' }, 0), 'NOT_FOUND');
      await profile.createWithDefaults({ ...newProfile, name: null });
      const updated = await profile.update({ locale: 'en', name: ' Sam ' }, 0);
      assert(updated.version === 1 && updated.locale === 'en', 'locale updated');
      assert(updated.name === 'Sam' && updated.baseCurrency === 'SAR', 'other fields kept');
      await rejectsWith(() => profile.update({ locale: 'ar' }, 0), 'VERSION_CONFLICT');
      await rejectsWith(() => profile.update({ name: 'x'.repeat(81) }, 1), 'VALIDATION_ERROR');
      const cleared = await profile.update({ name: null }, 1);
      assert(cleared.name === null && cleared.locale === 'en', 'name cleared');
      await store.close();
    },
  ],
  [
    'migration: a profile written before EP-008 gets name null (v3) with nothing lost',
    async (open, db, writeV1) => {
      await writeV1(db, {
        wallets: [],
        categories: [],
        profile: [
          {
            id: OWNER,
            ownerId: OWNER,
            createdAt: NOW,
            updatedAt: NOW,
            schemaVersion: 1,
            version: 4,
            deletedAt: null,
            deviceId: DEVICE,
            locale: 'ar',
            baseCurrency: 'KWD',
            timeZone: 'Asia/Kuwait',
          },
        ],
      });
      const store = await open(db);
      const migrated = await repos(store, 0x8400).profile.get();
      assert(migrated !== null, 'profile kept');
      assert(ProfileSchema.safeParse(migrated).success, 'migrated profile is valid');
      assert(migrated.name === null && migrated.schemaVersion === 2, 'name added');
      assert(
        migrated.version === 4 && migrated.baseCurrency === 'KWD' && migrated.locale === 'ar',
        'profile data lost',
      );
      await store.close();
    },
  ],
];

/** Runs every case on a fresh database named `${prefix}-${index}`; never throws. */
export async function runConformance(
  open: OpenStore,
  prefix: string,
  writeV1: WriteV1Records,
): Promise<ConformanceResult[]> {
  const results: ConformanceResult[] = [];
  for (const [index, [name, run]] of CASES.entries()) {
    try {
      await run(open, `${prefix}-${String(index)}`, writeV1);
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
