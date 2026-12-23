// Adapter conformance suite (EP-005). Framework-free so the same cases run under Vitest
// (SQLite on Node), in browser pages (IndexedDB via Playwright) and in the Android app
// (expo-sqlite with SQLCipher). Every LocalStore implementation must pass all cases.
import {
  CategorySchema,
  DEFAULT_CATEGORIES,
  STARTER_SUBCATEGORIES,
  ProfileSchema,
  TransactionSchema,
  WalletSchema,
  type LedgerCommand,
  type Wallet,
} from '@expense-planner/contracts';
import {
  balanceFromDayTotals,
  entryIdsOf,
  occurrenceIdOf,
  dashboardPreferencesId,
  profileSettingsId,
  scheduleItemIdOf,
  scheduleVersionIdOf,
  postingIdsOf,
  recordLinkId,
  tagId,
  merchantId,
  uuidV5,
  outstandingOf,
  walletBalance,
  walletDayTotalsOf,
  walletTotals,
  type IdGenerator,
} from '@expense-planner/domain';
import { LedgerStore, TRANSACTIONS_SINCE_EXPORT, readWalletDayTotals } from '../ledgerStore.ts';
import {
  AssetRepository,
  HoldingRepository,
  CategoryRepository,
  CloudStateRepository,
  DebtRepository,
  PersonRepository,
  GoalRepository,
  MemberBudgetRepository,
  PaymentCardRepository,
  WalletDetailsRepository,
  HouseholdRepository,
  DashboardPreferencesRepository,
  ProfileSettingsRepository,
  DebtScheduleRepository,
  GoalRuleError,
  TagRepository,
  TagNameInUseError,
  MerchantRepository,
  ProductRepository,
  NameInUseError,
  EventRepository,
  ProfileRepository,
  BudgetRepository,
  MovementRepository,
  RefundRepository,
  RecordLinkRepository,
  TemplateRepository,
  SettingsRepository,
  ExchangeRateRepository,
  RecurringRepository,
  TransactionRepository,
  WalletRepository,
  categoryDisplayName,
} from '../repositories/index.ts';
import type { RepositoryContext } from '../repositories/index.ts';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import { CURSOR_META, recordingStore, type OutboxItem } from '../sync/outbox.ts';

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
  /** Transactions as written before EP-010 added the priority. */
  transactions?: Record<string, unknown>[];
  /** Ledger entries, which no migration may ever change. */
  entries?: Record<string, unknown>[];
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
    priority: null,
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

const ledgerRevision = (store: LocalStore) =>
  store.transaction((tx) => tx.getMeta('ledger.revision'));

type Case = (open: OpenStore, db: string, writeV1: WriteV1Records) => Promise<void>;

function repos(store: LocalStore, start: number) {
  const ctx: RepositoryContext = {
    ownerId: OWNER,
    deviceId: DEVICE,
    ids: idsFrom(start),
    now: () => NOW,
  };
  const ledger = new LedgerStore(store, OWNER, idsFrom(start + 0x10000), {
    compareWithFullLedger: true,
  });
  return {
    ledger,
    wallets: new WalletRepository(store, ledger, ctx),
    categories: new CategoryRepository(store, ctx),
    profile: new ProfileRepository(store, ctx),
    transactions: new TransactionRepository(store, ledger, ctx),
    movements: new MovementRepository(store, ledger, ctx),
    refunds: new RefundRepository(store, ledger, ctx),
    links: new RecordLinkRepository(store, ctx),
    templates: new TemplateRepository(store, ctx),
    rates: new ExchangeRateRepository(store, ctx),
    recurring: new RecurringRepository(store, ledger, ctx),
    budgets: new BudgetRepository(store, ctx),
    people: new PersonRepository(store, ctx),
    debts: new DebtRepository(store, ledger, ctx),
    goals: new GoalRepository(store, ctx),
    memberBudgets: new MemberBudgetRepository(store, ctx),
    cards: new PaymentCardRepository(store, ctx),
    walletDetails: new WalletDetailsRepository(store, ctx),
    household: new HouseholdRepository(store, ctx),
    tags: new TagRepository(store, ctx),
    merchants: new MerchantRepository(store, ctx),
    products: new ProductRepository(store, ctx),
    events: new EventRepository(store, ctx),
    dashboardPreferences: new DashboardPreferencesRepository(store, ctx),
    profileSettings: new ProfileSettingsRepository(store, ctx),
    debtSchedules: new DebtScheduleRepository(store, ctx),
    assets: new AssetRepository(store, ledger, ctx),
    holdings: new HoldingRepository(store, ledger, ctx),
  };
}

const expenseInput = (n: number, walletId: string, amountMinor: number) => ({
  transactionId: uuid(n),
  kind: 'expense' as const,
  walletId,
  categoryId: null,
  amountMinor,
  note: null,
  priority: 'normal' as const,
  affectsBalance: true,
  inReports: true,
  ...WHEN,
});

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
    'wallets: classification fields (ADR-026) are optional, saved and read back',
    async (open, db) => {
      const store = await open(db);
      const { wallets, ledger } = repos(store, 0x1800);
      const other = await wallets.create({ ...newWallet('Savings', 5000), type: 'other' });
      assert(!('includeInAvailableCash' in other) && !('isRestricted' in other), 'no field added');
      const before = (await ledger.load()).state.entries.length;
      const marked = await wallets.update(
        other.id,
        { includeInAvailableCash: true, isRestricted: true },
        0,
      );
      assert(WalletSchema.safeParse(marked).success, 'classified wallet is invalid');
      const reread = await wallets.get(other.id);
      assert(
        reread?.includeInAvailableCash === true && reread.isRestricted === true,
        'fields not saved',
      );
      const cleared = await wallets.update(other.id, { isRestricted: false }, marked.version);
      assert(cleared.isRestricted === false && cleared.includeInAvailableCash === true, 'cleared');
      const after = (await ledger.load()).state;
      assert(after.entries.length === before, 'a classification change posted entries');
      assert(walletBalance(after.entries, other.id) === 5000, 'balance changed');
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
        priority: null,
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
        priority: null,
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
        priority: null,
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
    'categories: two levels, names unique per parent, archived parents (ADR-017)',
    async (open, db) => {
      const store = await open(db);
      const { categories } = repos(store, 0x5800);
      await categories.seedDefaults();
      const food = await categories.create({ kind: 'expense', name: 'Food & dining' });
      const coffee = await categories.create({
        kind: 'expense',
        name: 'Coffee shops',
        parentId: food.id,
      });
      // The same name under another parent, or as a subcategory of a built-in name, is fine.
      const travel = await categories.create({ kind: 'expense', name: 'Trips' });
      await categories.create({ kind: 'expense', name: 'Coffee shops', parentId: travel.id });
      await categories.create({ kind: 'expense', name: 'Groceries', parentId: food.id });
      await rejectsAny(
        () => categories.create({ kind: 'expense', name: ' coffee SHOPS ', parentId: food.id }),
        'VALIDATION_ERROR',
      );
      // No third level, and a main category with subcategories cannot move under another.
      await rejectsAny(
        () => categories.create({ kind: 'expense', name: 'Espresso', parentId: coffee.id }),
        'VALIDATION_ERROR',
      );
      await rejectsAny(
        () => categories.update(food.id, { parentId: travel.id }, 0),
        'VALIDATION_ERROR',
      );
      // A subcategory can move to another main category (not onto a sibling's name), and
      // back to the top level.
      await rejectsAny(
        () => categories.update(coffee.id, { parentId: travel.id }, 0),
        'VALIDATION_ERROR',
      );
      const moved = await categories.update(
        coffee.id,
        { parentId: travel.id, name: 'Coffee & tea' },
        0,
      );
      assert(moved.parentId === travel.id, 'subcategory not moved');
      const promoted = await categories.update(moved.id, { parentId: null, name: 'Cafés' }, 1);
      assert(promoted.parentId === null, 'subcategory not promoted');
      // Archived main categories take no new subcategories; a subcategory waits for its parent.
      const sub = await categories.create({ kind: 'expense', name: 'Bakery', parentId: food.id });
      const archivedSub = await categories.archive(sub.id, 0);
      await categories.archive(food.id, 0);
      await rejectsAny(
        () => categories.create({ kind: 'expense', name: 'Snacks', parentId: food.id }),
        'VALIDATION_ERROR',
      );
      await rejectsAny(() => categories.unarchive(archivedSub.id, 1), 'VALIDATION_ERROR');
      await categories.unarchive(food.id, 1);
      await categories.unarchive(archivedSub.id, 1);
      // A main category with subcategories is archived, never deleted.
      await rejectsAny(() => categories.delete(food.id, 2), 'VALIDATION_ERROR');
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
        priority: null,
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
    'transactions: record, revise across wallets and void keep balances equal to the ledger',
    async (open, db) => {
      const store = await open(db);
      const { wallets, transactions } = repos(store, 0xa000);
      const cash = await wallets.create(newWallet('Cash', 20000));
      const bank = await wallets.create(newWallet('Bank', 0));
      const balance = async (id: string) => walletBalance(await wallets.entries(id), id);

      const spent = await transactions.record(expenseInput(0xa100, cash.id, 5000), uuid(0xa101));
      assert(spent.priority === 'normal' && spent.schemaVersion === 2, 'priority stored');
      assert((await balance(cash.id)) === 15000, 'AT-01: 200 - 50 = 150');

      const moved = await transactions.revise(
        { ...expenseInput(0xa100, bank.id, 7000), priority: null },
        0,
        uuid(0xa102),
      );
      assert(moved.version === 1 && moved.walletId === bank.id, 'revised');
      assert((await balance(cash.id)) === 20000 && (await balance(bank.id)) === -7000, 'moved');
      await rejectsWith(
        () => transactions.revise(expenseInput(0xa100, bank.id, 1), 0, uuid(0xa103)),
        'VERSION_CONFLICT',
      );

      const voided = await transactions.void(spent.id, 1, uuid(0xa104));
      assert(voided.status === 'void', 'voided');
      assert((await balance(bank.id)) === 0, 'void restores the balance');
      const kinds = (await wallets.entries(bank.id)).map((e) => e.entryType).join();
      assert(kinds === 'OPENING,POSTING,REVERSAL', `bank entries: ${kinds}`);
      // The transaction now belongs to Bank; voided, it still counts as use (EP-007).
      assert(await wallets.inUse(bank.id), 'a voided transaction still counts as use');
      // Cash no longer holds any record, but its ledger rows stay: history blocks a delete (EP-077).
      assert(await wallets.inUse(cash.id), 'a wallet whose transaction moved out is still in use');
      let refused = false;
      await wallets.delete(cash.id, (await wallets.get(cash.id))!.version).catch(() => {
        refused = true;
      });
      assert(refused, 'a wallet with history cannot be deleted');
      assert((await wallets.get(cash.id))?.deletedAt === null, 'the wallet stays');
      await store.close();
    },
  ],
  [
    'transactions: a retry later in time posts nothing more; a reused key is refused',
    async (open, db) => {
      const store = await open(db);
      let tick = 0;
      const ctx: RepositoryContext = {
        ownerId: OWNER,
        deviceId: DEVICE,
        ids: idsFrom(0xa200),
        now: () => `2026-11-04T09:00:0${String(tick++ % 10)}.000Z`,
      };
      const ledger = new LedgerStore(store, OWNER, idsFrom(0xa300));
      const wallets = new WalletRepository(store, ledger, ctx);
      const transactions = new TransactionRepository(store, ledger, ctx);
      const cash = await wallets.create(newWallet('Cash', 20000));
      const key = uuid(0xa400);
      const first = await transactions.record(expenseInput(0xa401, cash.id, 5000), key);
      // The retry is the same command issued later (S04 keeps its record ids, EP-109).
      const again = await transactions.record(expenseInput(0xa401, cash.id, 5000), key);
      assert(again.id === first.id, 'the retry returns the first transaction');
      // EP-115 (F3): the same key with another command (here a new record id) is refused.
      let refused = false;
      try {
        await transactions.record(expenseInput(0xa402, cash.id, 5000), key);
      } catch (error) {
        refused = error instanceof StoreError && error.code === 'IDEMPOTENCY_REPLAY';
      }
      assert(refused, 'a reused key with another command was not refused');
      assert((await transactions.get(uuid(0xa402))) === null, 'the refused command wrote a record');
      const entries = await wallets.entries(cash.id);
      assert(entries.length === 2, `exactly one posting (AT-01), got ${entries.length - 1}`);
      assert(walletBalance(entries, cash.id) === 15000, 'balance 150');
      await store.close();
    },
  ],
  [
    'transfers: same currency with a fee, cross currency with a rate, revise and void',
    async (open, db) => {
      const store = await open(db);
      const { wallets, transactions, categories } = repos(store, 0xa500);
      await categories.seedDefaults();
      const fees = (await categories.list()).find((c) => c.seedKey === 'fees');
      assert(fees !== undefined, 'fees category seeded');
      const a = await wallets.create(newWallet('A', 10000));
      const b = await wallets.create(newWallet('B', 0));
      const usd = await wallets.create({ ...newWallet('USD', 0), currency: 'USD' });
      const balance = async (id: string) => walletBalance(await wallets.entries(id), id);
      const transfer = (n: number, to: string, src: number, dst: number, extra = {}) => ({
        transferId: uuid(n),
        sourceWalletId: a.id,
        destinationWalletId: to,
        sourceAmountMinor: src,
        destinationAmountMinor: dst,
        rate: null,
        note: null,
        fee: null,
        ...WHEN,
        ...extra,
      });

      const sent = await transactions.recordTransfer(
        transfer(0xa600, b.id, 4000, 4000, {
          fee: { transactionId: uuid(0xa601), amountMinor: 100, categoryId: fees.id },
        }),
        uuid(0xa602),
      );
      assert(sent.fee?.amountMinor === 100 && sent.fee.categoryId === fees.id, 'fee linked');
      assert((await balance(a.id)) === 5900 && (await balance(b.id)) === 4000, 'AT-02 legs + fee');

      const fx = await transactions.recordTransfer(
        transfer(0xa700, usd.id, 3750, 1000, { rate: '0.266667' }),
        uuid(0xa701),
      );
      assert(fx.transfer.rate === '0.266667' && fx.transfer.destinationCurrency === 'USD', 'rate');
      assert((await balance(usd.id)) === 1000, 'destination amount is authoritative');

      await transactions.reviseTransfer(transfer(0xa600, b.id, 3000, 3000), 0, uuid(0xa603));
      assert((await balance(a.id)) === 3250 && (await balance(b.id)) === 3000, 'revised, fee gone');
      assert((await transactions.getTransfer(uuid(0xa600)))?.fee === null, 'fee removed');
      await transactions.voidTransfer(uuid(0xa600), 1, uuid(0xa604));
      assert((await balance(a.id)) === 6250 && (await balance(b.id)) === 0, 'void');
      await store.close();
    },
  ],
  [
    'migration: transactions written before EP-010 get priority null (v4) with nothing lost',
    async (open, db, writeV1) => {
      await writeV1(db, {
        wallets: [],
        categories: [],
        transactions: [
          {
            id: uuid(0xa800),
            ownerId: OWNER,
            createdAt: NOW,
            updatedAt: NOW,
            schemaVersion: 1,
            version: 2,
            deletedAt: null,
            deviceId: DEVICE,
            ...WHEN,
            kind: 'expense',
            walletId: uuid(0xa801),
            categoryId: null,
            amountMinor: 1234,
            currency: 'SAR',
            note: 'kept',
            affectsBalance: true,
            inReports: true,
            status: 'posted',
            transferId: null,
          },
        ],
      });
      const store = await open(db);
      const migrated = await repos(store, 0xa900).transactions.get(uuid(0xa800));
      assert(migrated !== null, 'transaction kept');
      assert(TransactionSchema.safeParse(migrated).success, 'migrated transaction is valid');
      assert(migrated.priority === null && migrated.schemaVersion === 2, 'priority added');
      assert(migrated.note === 'kept' && migrated.version === 2, 'data lost');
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
        seeded.length === DEFAULT_CATEGORIES.length + STARTER_SUBCATEGORIES.length,
        `expected all built-ins, got ${seeded.length}`,
      );
      for (const starter of STARTER_SUBCATEGORIES) {
        const parent = seeded.find((c) => c.seedKey === starter.parent);
        const child = seeded.find((c) => c.seedKey === starter.key);
        assert(!!parent && child?.parentId === parent.id, `${starter.key} is under its main`);
        assert(child?.name === null && child.kind === parent?.kind, `${starter.key} follows it`);
      }
      assert(
        (await categories.seedDefaults()) === 0,
        'seeding the main categories again adds none',
      );

      const again = await repos(store, 0x8100).profile.createWithDefaults({
        ...newProfile,
        name: 'Other',
      });
      assert(!again.created && again.profile.name === 'Sara', 'retry must not overwrite');
      assert(
        (await categories.list()).length ===
          DEFAULT_CATEGORIES.length + STARTER_SUBCATEGORIES.length,
        'no duplicates',
      );
      // ADR-036: a deleted starter is not brought back by a retry.
      const coffee = (await categories.list()).find((c) => c.seedKey === 'dining_coffee');
      await categories.delete(coffee!.id, coffee!.version);
      await repos(store, 0x8110).profile.createWithDefaults(newProfile);
      assert(
        !(await categories.list()).some((c) => c.seedKey === 'dining_coffee'),
        'stays deleted',
      );
      await store.close();

      // ADR-036: a profile from before the starters never gains them.
      const older = await open(`${db}-older`);
      const earlier = repos(older, 0x8120);
      await older.transaction((tx) => tx.put('profile', first.profile, null));
      await earlier.categories.seedDefaults();
      const before = (await earlier.categories.list()).length;
      assert(before === DEFAULT_CATEGORIES.length, 'older profile has main categories only');
      assert(!(await earlier.profile.createWithDefaults(newProfile)).created, 'stays existing');
      await earlier.categories.seedDefaults();
      assert((await earlier.categories.list()).length === before, 'older profile is unchanged');
      await older.close();

      const reopened = await open(db);
      assert((await repos(reopened, 0x8200).profile.get())?.locale === 'ar', 'profile persisted');
      await reopened.close();
    },
  ],
  [
    'categories: version 2 records stay usable; affectsRecords sees transactions and budgets',
    async (open, db) => {
      const store = await open(db);
      const { categories, profile, wallets, budgets, transactions } = repos(store, 0x8400);
      await profile.createWithDefaults(newProfile);
      const all = await categories.list();
      const groceries = all.find((c) => c.seedKey === 'groceries')!;
      const dining = all.find((c) => c.seedKey === 'dining')!;
      const fuel = all.find((c) => c.seedKey === 'fuel')!;
      assert(groceries.schemaVersion === 3, 'new categories carry version 3 (ADR-036)');
      // A record stored before ADR-036, as older installs have them.
      await store.transaction((tx) =>
        tx.put('categories', { ...groceries, schemaVersion: 2, version: 7 }, groceries.version),
      );
      const stored = await categories.get(groceries.id);
      assert(stored?.schemaVersion === 2 && stored.seedKey === 'groceries', 'it still reads');
      const moved = await categories.update(groceries.id, { parentId: fuel.id }, stored.version);
      assert(moved.id === groceries.id && moved.parentId === fuel.id, 'it still moves');
      assert(moved.schemaVersion === 3 && moved.seedKey === 'groceries', 'a write raises it');

      assert(!(await categories.affectsRecords(dining.id)), 'nothing names this category yet');
      assert(!(await categories.affectsRecords(groceries.id)), 'nor this one');
      const cash = await wallets.create(newWallet('Cash'));
      await transactions.record(
        { ...expenseInput(0x8451, cash.id, 100), categoryId: groceries.id },
        uuid(0x8452),
      );
      assert(await categories.affectsRecords(groceries.id), 'a transaction names it');
      await budgets.create({
        name: 'Dining',
        period: 'month',
        limitMinor: 100,
        currency: 'SAR',
        categoryIds: [dining.id],
      });
      assert(await categories.affectsRecords(dining.id), 'a budget names it');
      await store.close();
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
      // A database from before EP-015 gains the templates table (migration 5), empty.
      assert((await repos(store, 0x8500).templates.list()).length === 0, 'templates table');
      assert((await repos(store, 0x8600).budgets.list()).length === 0, 'budgets table');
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
  [
    'history: dated records newest first, ties by id, cursor paging, bounds and tombstones (EP-011)',
    async (open, db) => {
      const store = await open(db);
      const dated = (n: number, occurredAt: string, deletedAt: string | null = null) => ({
        id: uuid(0x9000 + n),
        ownerId: OWNER,
        createdAt: NOW,
        updatedAt: NOW,
        schemaVersion: 2,
        version: 0,
        deletedAt,
        deviceId: DEVICE,
        occurredAt,
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: occurredAt.slice(0, 10),
        kind: 'expense' as const,
        walletId: uuid(1),
        categoryId: null,
        amountMinor: 100 + n,
        currency: 'SAR' as const,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        status: 'posted' as const,
        transferId: null,
      });
      const t = (h: string) => `2026-11-0${h}:00:00.000Z`;
      await store.transaction(async (tx) => {
        await tx.put('transactions', dated(1, t('1T09')), null);
        await tx.put('transactions', dated(2, t('3T09')), null);
        await tx.put('transactions', dated(3, t('2T09')), null); // same time as 4 and 5
        await tx.put('transactions', dated(5, t('2T09')), null);
        await tx.put('transactions', dated(4, t('2T09')), null);
        await tx.put('transactions', dated(6, t('4T09'), NOW), null); // tombstoned
        await tx.put('transactions', { ...dated(7, t('1T09')), ownerId: uuid(0xa1) }, null);
        await tx.put(
          'transfers',
          {
            id: uuid(0x9100),
            ownerId: OWNER,
            createdAt: NOW,
            updatedAt: NOW,
            schemaVersion: 1,
            version: 0,
            deletedAt: null,
            deviceId: DEVICE,
            occurredAt: t('2T10'),
            occurredTz: 'Asia/Riyadh',
            occurredLocalDate: '2026-11-02',
            sourceWalletId: uuid(1),
            destinationWalletId: uuid(2),
            sourceAmountMinor: 500,
            sourceCurrency: 'SAR',
            destinationAmountMinor: 500,
            destinationCurrency: 'SAR',
            rate: null,
            note: null,
            status: 'posted',
          },
          null,
        );
      });
      const read = async (options: { fromAt?: string; toAt?: string } = {}) => {
        const pages: number[][] = [];
        let after: string | null = null;
        do {
          const page = await store.transaction((tx) =>
            tx.listByOccurred('transactions', { ownerId: OWNER, after, limit: 2, ...options }),
          );
          pages.push(page.items.map((r) => r.amountMinor - 100));
          after = page.next;
        } while (after !== null);
        return JSON.stringify(pages);
      };
      const all = await read();
      assert(all === JSON.stringify([[2, 5], [4, 3], [1]]), `unexpected order ${all}`);
      const bounded = await read({ fromAt: t('2T09'), toAt: t('2T09') });
      assert(bounded === JSON.stringify([[5, 4], [3]]), `unexpected bounded pages ${bounded}`);
      const upTo = await read({ toAt: t('2T09') });
      assert(
        upTo ===
          JSON.stringify([
            [5, 4],
            [3, 1],
          ]),
        `unexpected toAt pages ${upTo}`,
      );
      const transfers = await store.transaction((tx) =>
        tx.listByOccurred('transfers', { ownerId: OWNER }),
      );
      assert(transfers.items.length === 1 && transfers.next === null, 'transfers listed by time');
      // A revision that moves the time moves the record.
      await store.transaction((tx) =>
        tx.put('transactions', { ...dated(1, t('5T09')), version: 1 }, 0),
      );
      const moved = await read();
      assert(moved === JSON.stringify([[1, 2], [5, 4], [3]]), `revision not reordered ${moved}`);
      await rejectsWith(
        () =>
          store.transaction((tx) =>
            tx.listByOccurred('transactions', { ownerId: OWNER, after: 'garbage' }),
          ),
        'VALIDATION_ERROR',
      );
      await store.close();
    },
  ],
  [
    'templates: create, edit, mark used, delete; nothing posts; old databases gain the table',
    async (open, db) => {
      const store = await open(db);
      const { templates, ledger, wallets } = repos(store, 0xa000);
      const wallet = await wallets.create(newWallet('Cash', 10000));
      const entriesBefore = (await ledger.load()).state.entries.length;
      const input = {
        title: ' Weekly groceries ',
        type: 'expense' as const,
        amountMinor: 25000,
        walletId: wallet.id,
        destinationWalletId: null,
        destinationAmountMinor: null,
        categoryId: null,
        priority: 'essential' as const,
        note: 'Market',
        excludeFromBalance: false,
        feeMinor: null,
      };
      const created = await templates.create(input);
      assert(created.title === 'Weekly groceries' && created.useCount === 0, 'template fields');
      const used = await templates.markUsed(created.id);
      assert(used.useCount === 1 && used.lastUsedAt !== null && used.version === 1, 'mark used');
      await rejectsWith(() => templates.update(created.id, input, 0), 'VERSION_CONFLICT');
      const edited = await templates.update(created.id, { ...input, amountMinor: null }, 1);
      assert(edited.amountMinor === null && edited.useCount === 1, 'edit keeps usage');
      await rejectsWith(
        () => templates.create({ ...input, type: 'transfer', categoryId: wallet.id }),
        'VALIDATION_ERROR',
      );
      await rejectsWith(() => templates.create({ ...input, title: '  ' }), 'VALIDATION_ERROR');
      assert((await templates.list()).length === 1, 'one template listed');
      // EP-065: a template made before EP-065 has neither field (absent = active, not a favourite).
      assert(
        created.archivedAt === undefined && created.favourite === undefined,
        'new fields stay absent until used',
      );
      const archived = await templates.setArchived(created.id, true, 2);
      assert(
        typeof archived.archivedAt === 'string' &&
          archived.version === 3 &&
          archived.useCount === 1 &&
          archived.lastUsedAt === used.lastUsedAt,
        'archive keeps usage',
      );
      assert(
        (await templates.setArchived(created.id, true, 3)).version === 3,
        'archiving again writes nothing',
      );
      const favourite = await templates.setFavourite(created.id, true, 3);
      assert(
        favourite.favourite === true && favourite.archivedAt === archived.archivedAt,
        'favourite keeps the archive date',
      );
      await rejectsWith(() => templates.setFavourite(created.id, false, 3), 'VERSION_CONFLICT');
      const restored = await templates.setArchived(created.id, false, 4);
      assert(restored.archivedAt === null && restored.version === 5, 'restored');
      const reread = await templates.get(created.id);
      assert(reread?.favourite === true && reread.archivedAt === null, 'flags stored');
      const kept = await templates.update(created.id, input, 5);
      assert(kept.favourite === true && kept.archivedAt === null, 'an S13 edit keeps the flags');
      assert((await templates.list()).length === 1, 'archive and restore keep the template');
      await templates.delete(created.id, 6);
      assert(
        (await templates.list()).length === 0 && (await templates.get(created.id)) === null,
        'deleted',
      );
      assert(
        (await ledger.load()).state.entries.length === entriesBefore,
        'a template posted something',
      );
      await store.close();
    },
  ],
  [
    'budgets: create, edit, archive; one active budget per category; nothing posts',
    async (open, db) => {
      const store = await open(db);
      const { budgets, ledger } = repos(store, 0xb800);
      const food = uuid(0xf01);
      const rent = uuid(0xf02);
      const before = (await ledger.load()).state.entries.length;
      const input = {
        name: ' Food ',
        currency: 'SAR' as const,
        limitMinor: 100000,
        categoryIds: [food, food],
        period: 'month' as const,
      };
      const created = await budgets.create(input);
      assert(created.name === 'Food' && created.categoryIds.length === 1, 'budget fields');
      await rejectsWith(() => budgets.create({ ...input, name: 'Again' }), 'VALIDATION_ERROR');
      await rejectsWith(() => budgets.create({ ...input, limitMinor: 0 }), 'VALIDATION_ERROR');
      await rejectsWith(() => budgets.create({ ...input, categoryIds: [] }), 'VALIDATION_ERROR');
      const edited = await budgets.update(created.id, { ...input, limitMinor: 120000 }, 0);
      assert(edited.limitMinor === 120000 && edited.version === 1, 'budget edit');
      await rejectsWith(() => budgets.update(created.id, input, 0), 'VERSION_CONFLICT');
      const rentBudget = await budgets.create({ ...input, name: 'Rent', categoryIds: [rent] });
      await budgets.archive(created.id, 1);
      assert((await budgets.list()).length === 1, 'archived budget hidden');
      assert(
        (await budgets.list({ includeArchived: true })).length === 2,
        'archived listed on request',
      );
      // The category is free again while its budget is archived, so restoring it would clash.
      await budgets.create({ ...input, name: 'Food 2' });
      await rejectsWith(() => budgets.unarchive(created.id, 2), 'VALIDATION_ERROR');
      assert(rentBudget.archivedAt === null, 'rent budget active');
      assert((await ledger.load()).state.entries.length === before, 'a budget posted something');
      await store.close();
    },
  ],
  [
    'movements: balance, revise, void, retry after a restart, and wallet use (ADR-019)',
    async (open, db) => {
      const store = await open(db);
      const { wallets, movements } = repos(store, 0xb100);
      const cash = await wallets.create(newWallet('Cash', 10000));
      const other = await wallets.create(newWallet('Other', 0));
      const balance = async (id: string) => walletBalance(await wallets.entries(id), id);
      const input = (amountMinor: number, extra = {}) => ({
        movementId: uuid(0xb200),
        walletId: cash.id,
        purpose: 'ASSET_BUY' as const,
        amountMinor,
        subject: null,
        note: null,
        ...WHEN,
        ...extra,
      });
      const count = async () => store.transaction((tx) => tx.getMeta(TRANSACTIONS_SINCE_EXPORT));
      const startCount = await count();
      assert(startCount === null, `export count starts at ${String(startCount)}`);

      const recorded = await movements.record(input(3000), uuid(0xb201));
      assert(recorded.version === 0 && recorded.currency === 'SAR', 'movement fields');
      assert((await balance(cash.id)) === 7000, 'purchase lowers the wallet');
      assert((await count()) === '1', 'a new movement counts toward the export reminder');
      const repeat = await movements.record(input(3000), uuid(0xb201));
      assert(repeat.id === recorded.id && (await balance(cash.id)) === 7000, 'retry posted again');
      assert((await count()) === '1', 'a retry counted again');
      await store.close();

      // Same key after a restart: nothing more is posted.
      const reopened = await open(db);
      const after = repos(reopened, 0xb300);
      await after.movements.record(input(3000), uuid(0xb201));
      assert(
        walletBalance(await after.wallets.entries(cash.id), cash.id) === 7000,
        'retry after a restart posted again',
      );
      await rejectsWith(
        () => after.movements.revise(input(1), 5, uuid(0xb202)),
        'VERSION_CONFLICT',
      );
      const revised = await after.movements.revise(input(2000), 0, uuid(0xb203));
      assert(revised.version === 1, 'revise raises the version');
      const balanceNow = async (id: string) => walletBalance(await after.wallets.entries(id), id);
      assert((await balanceNow(cash.id)) === 8000, 'revise reverses and replaces');
      assert(
        (await reopened.transaction((tx) => tx.getMeta(TRANSACTIONS_SINCE_EXPORT))) === '1',
        'a revision counted again',
      );
      const entries = await after.wallets.entries(cash.id);
      assert(
        entries.filter((e) => e.sourceType === 'movement').length === 3,
        'one posting, one reversal, one replacement',
      );

      const inUse = await after.wallets.inUse(cash.id);
      assert(inUse, 'a movement puts the wallet in use');
      assert(!(await after.wallets.inUse(other.id)), 'the other wallet is unused');
      await rejectsWith(() => after.wallets.delete(cash.id, 0), 'VALIDATION_ERROR');

      const voided = await after.movements.void(uuid(0xb200), 1, uuid(0xb204));
      assert(voided.status === 'void', 'voided');
      assert((await balanceNow(cash.id)) === 10000, 'void restores the balance');
      await rejectsWith(() => after.wallets.delete(cash.id, 0), 'VALIDATION_ERROR');
      assert(await after.wallets.inUse(cash.id), 'a voided movement still counts as use');
      assert(
        (await after.movements.listForWallet(cash.id)).length === 1 &&
          (await after.transactions.listByOccurred()).items.length === 0,
        'a movement is listed as a movement, never as a transaction',
      );

      await after.wallets.archive(other.id, 0);
      await rejectsWith(
        () =>
          after.movements.record(
            input(1, { movementId: uuid(0xb205), walletId: other.id }),
            uuid(0xb206),
          ),
        'VALIDATION_ERROR',
      );
      await reopened.close();
    },
  ],
  [
    'refunds: balance, cap, restart, retry, link, void and wallet use (ADR-025)',
    async (open, db) => {
      const store = await open(db);
      const { wallets, transactions, categories, refunds } = repos(store, 0xd100);
      await categories.seedDefaults();
      const groceries = (await categories.list()).find((c) => c.seedKey === 'groceries');
      const salary = (await categories.list()).find((c) => c.kind === 'income');
      assert(groceries !== undefined && salary !== undefined, 'categories seeded');
      const cash = await wallets.create(newWallet('Cash', 100000));
      const other = await wallets.create(newWallet('Other', 0));
      const balance = async (id: string) => walletBalance(await wallets.entries(id), id);
      const jacket = uuid(0xd200);
      await transactions.record(
        {
          transactionId: jacket,
          kind: 'expense',
          walletId: cash.id,
          categoryId: groceries.id,
          amountMinor: 30000,
          note: null,
          priority: null,
          affectsBalance: true,
          inReports: true,
          ...WHEN,
        },
        uuid(0xd201),
      );
      const originalEntries = (await wallets.entries(cash.id)).filter((e) => e.sourceId === jacket);
      const input = (n: number, amountMinor: number, extra = {}) => ({
        refundId: uuid(n),
        walletId: cash.id,
        amountMinor,
        originalTransactionId: jacket as string | null,
        categoryId: null as string | null,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...WHEN,
        ...extra,
      });
      const count = () => store.transaction((tx) => tx.getMeta(TRANSACTIONS_SINCE_EXPORT));
      const startCount = await count();

      const first = await refunds.record(input(0xd300, 10000), uuid(0xd301));
      assert(first.version === 0 && first.currency === 'SAR', 'refund fields');
      assert((await balance(cash.id)) === 80000, 'the wallet rises by the refund');
      const again = await refunds.record(input(0xd300, 10000), uuid(0xd301));
      assert(again.id === first.id && (await balance(cash.id)) === 80000, 'a retry posts nothing');
      assert(
        (await count()) === String(Number(startCount) + 1),
        'a refund counts once for the export reminder',
      );
      await rejectsWith(
        () => refunds.record(input(0xd302, 20001), uuid(0xd303)),
        'VALIDATION_ERROR',
      );
      assert((await balance(cash.id)) === 80000, 'a rejected refund changes nothing');
      // EP-037: the indexed lookups return what a full read and filter would.
      const all = await refunds.list();
      const ofOriginal = await refunds.listForOriginal(first.originalTransactionId as string);
      assert(
        JSON.stringify(ofOriginal) ===
          JSON.stringify(
            all.filter((r) => r.originalTransactionId === first.originalTransactionId),
          ),
        'refunds of an expense by index',
      );
      assert(
        JSON.stringify(await refunds.listForWallet(cash.id)) ===
          JSON.stringify(all.filter((r) => r.walletId === cash.id)),
        'refunds of a wallet by index',
      );
      assert(
        (await transactions.get(jacket))?.version === 0 &&
          JSON.stringify((await wallets.entries(cash.id)).filter((e) => e.sourceId === jacket)) ===
            JSON.stringify(originalEntries),
        'the original and its entries never change',
      );
      await rejectsWith(() => transactions.void(jacket, 0, uuid(0xd304)), 'VALIDATION_ERROR');

      // After a restart the cap, the replay and the balance are read from storage.
      await store.close();
      const reopened = await open(db);
      const after = repos(reopened, 0xd400);
      await after.refunds.record(input(0xd300, 10000), uuid(0xd301));
      assert((await after.refunds.listForOriginal(jacket)).length === 1, 'still one refund');
      await rejectsWith(
        () => after.refunds.record(input(0xd305, 20001), uuid(0xd306)),
        'VALIDATION_ERROR',
      );
      const revised = await after.refunds.revise(input(0xd300, 12000), 0, uuid(0xd307));
      assert(
        revised.version === 1 &&
          walletBalance(await after.wallets.entries(cash.id), cash.id) === 82000,
        'revise re-posts',
      );

      // Unlinked: needs a usable expense category; a link posts nothing.
      const loose = (extra = {}) =>
        input(0xd310, 5000, {
          walletId: other.id,
          originalTransactionId: null,
          categoryId: groceries.id,
          ...extra,
        });
      await rejectsWith(
        () => after.refunds.record(loose({ categoryId: salary.id }), uuid(0xd311)),
        'VALIDATION_ERROR',
      );
      const unlinked = await after.refunds.record(loose(), uuid(0xd312));
      assert(unlinked.categoryId === groceries.id, 'an unlinked refund stores its category');
      const entries = (await after.wallets.entries(other.id)).length;
      const linked = await after.refunds.link(
        {
          refundId: unlinked.id,
          originalTransactionId: jacket,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
        },
        0,
        uuid(0xd313),
      );
      assert(linked.categoryId === null && linked.version === 1, 'linked to the original');
      assert((await after.wallets.entries(other.id)).length === entries, 'a link posts nothing');

      // A refund makes its wallet "in use", even when voided.
      const voided = await after.refunds.void(unlinked.id, 1, uuid(0xd314));
      assert(
        voided.status === 'void' &&
          walletBalance(await after.wallets.entries(other.id), other.id) === 0,
        'void restores',
      );
      assert(await after.wallets.inUse(other.id), 'a voided refund still counts as use');
      assert((await after.refunds.listForWallet(other.id)).length === 1, 'the record stays');
      await reopened.close();
    },
  ],
  [
    'export reminder counts each new record once: transaction, transfer, transfer with fee',
    async (open, db) => {
      const store = await open(db);
      const { wallets, transactions, categories } = repos(store, 0xb400);
      await categories.seedDefaults();
      const fees = (await categories.list()).find((c) => c.seedKey === 'fees');
      assert(fees !== undefined, 'fees category seeded');
      const a = await wallets.create(newWallet('A', 10000));
      const b = await wallets.create(newWallet('B', 0));
      const count = () => store.transaction((tx) => tx.getMeta(TRANSACTIONS_SINCE_EXPORT));
      const transfer = (n: number, extra = {}) => ({
        transferId: uuid(n),
        sourceWalletId: a.id,
        destinationWalletId: b.id,
        sourceAmountMinor: 100,
        destinationAmountMinor: 100,
        rate: null,
        note: null,
        fee: null,
        ...WHEN,
        ...extra,
      });
      await transactions.recordTransfer(transfer(0xb500), uuid(0xb501));
      assert((await count()) === '1', 'a transfer counts once');
      await transactions.recordTransfer(
        transfer(0xb502, {
          fee: { transactionId: uuid(0xb503), amountMinor: 5, categoryId: fees.id },
        }),
        uuid(0xb504),
      );
      assert((await count()) === '2', 'a transfer and its fee count once');
      await transactions.reviseTransfer(
        transfer(0xb500, {
          fee: { transactionId: uuid(0xb505), amountMinor: 5, categoryId: fees.id },
        }),
        0,
        uuid(0xb506),
      );
      assert((await count()) === '2', 'a revision adding a fee counts nothing');
      await transactions.voidTransfer(uuid(0xb500), 1, uuid(0xb507));
      assert((await count()) === '2', 'a void counts nothing');
      await store.close();
    },
  ],
  [
    'migration 7 leaves older ledger entries and balances exactly as they were',
    async (open, db, writeV1) => {
      const wallet = {
        id: uuid(1),
        ownerId: OWNER,
        createdAt: NOW,
        updatedAt: NOW,
        schemaVersion: 1,
        version: 0,
        deletedAt: null,
        deviceId: DEVICE,
        name: 'Old',
        currency: 'SAR',
        archivedAt: null,
      };
      const entry = {
        id: uuid(0xb600),
        ownerId: OWNER,
        createdAt: NOW,
        schemaVersion: 1,
        deviceId: DEVICE,
        ...WHEN,
        walletId: uuid(1),
        deltaMinor: 12345,
        currency: 'SAR',
        entryType: 'OPENING',
        sourceType: 'wallet',
        sourceId: uuid(1),
        reversesEntryId: null,
        affectsBalance: true,
        inReports: false,
      };
      await writeV1(db, { wallets: [wallet], categories: [], entries: [entry] });
      const store = await open(db);
      const { wallets, movements } = repos(store, 0xb700);
      const stored = await wallets.entries(uuid(1));
      assert(stored.length === 1, 'the old entry is there');
      const withoutSeq: Record<string, unknown> = { ...stored[0] };
      delete withoutSeq['seq'];
      assert(
        JSON.stringify(Object.entries(withoutSeq).sort()) ===
          JSON.stringify(Object.entries(entry).sort()),
        'the old entry changed',
      );
      assert(walletBalance(stored, uuid(1)) === 12345, 'the balance changed');
      assert((await movements.listForWallet(uuid(1))).length === 0, 'the new table starts empty');
      await store.close();
    },
  ],
  [
    'annotate: posts nothing, keeps history once, and survives a restart and a retry (ADR-020)',
    async (open, db) => {
      const store = await open(db);
      const { wallets, transactions, categories } = repos(store, 0xc100);
      const cash = await wallets.create(newWallet('Cash', 10000));
      const food = await categories.create({ kind: 'expense', name: 'Food' });
      const home = await categories.create({ kind: 'expense', name: 'Home' });
      const pay = await categories.create({ kind: 'income', name: 'Pay' });
      const input = { ...expenseInput(0xc200, cash.id, 2500), categoryId: food.id };
      await transactions.record(input, uuid(0xc201));
      const entries = async () => (await wallets.entries(cash.id)).length;
      const before = await entries();
      const count = await store.transaction((tx) => tx.getMeta(TRANSACTIONS_SINCE_EXPORT));

      const annotation = {
        transactionId: input.transactionId,
        categoryId: home.id,
        note: 'moved',
        priority: 'essential' as const,
      };
      const key = uuid(0xc202);
      const saved = await transactions.annotate(annotation, 0, key);
      assert(saved.version === 1 && saved.note === 'moved', 'the record changed');
      assert((await entries()) === before, 'annotate posted ledger entries');
      const again = await transactions.annotate(annotation, 0, key);
      assert(again.version === 1, 'a retry changed the record again');
      const after = await store.transaction((tx) => tx.getMeta(TRANSACTIONS_SINCE_EXPORT));
      assert(after === count, 'annotate counted toward the export reminder');
      await store.close();

      // After a restart: the same key changes nothing, and everything is still there.
      const reopened = await open(db);
      const later = repos(reopened, 0xc300);
      const retried = await later.transactions.annotate(annotation, 0, key);
      assert(retried.version === 1 && retried.categoryId === home.id, 'retry after a restart');
      assert((await later.wallets.entries(cash.id)).length === before, 'ledger entries changed');
      const history = await later.transactions.revisions(input.transactionId);
      assert(history.length === 1, `expected one revision, got ${history.length}`);
      const [first] = history;
      assert(
        first?.version === 1 &&
          first.recordType === 'transaction' &&
          first.earlier.categoryId === food.id &&
          first.earlier.note === null &&
          first.earlier.priority === 'normal',
        'the revision keeps the earlier values',
      );
      assert(
        walletBalance(await later.wallets.entries(cash.id), cash.id) === 7500,
        'the balance moved',
      );

      // A save with no changes changes nothing at all.
      const unchanged = await later.transactions.annotate(annotation, 1, uuid(0xc203));
      assert(unchanged.version === 1 && unchanged.updatedAt === saved.updatedAt, 'no-change save');
      assert((await later.transactions.revisions(input.transactionId)).length === 1, 'no-op row');

      // A stale form, and categories that cannot be used.
      await rejectsWith(
        () => later.transactions.annotate({ ...annotation, note: 'x' }, 0, uuid(0xc204)),
        'VERSION_CONFLICT',
      );
      const wrong = (categoryId: string | null, n: number) =>
        rejectsWith(
          () => later.transactions.annotate({ ...annotation, categoryId }, 1, uuid(n)),
          'VALIDATION_ERROR',
        );
      await wrong(uuid(0xc2ff), 0xc205);
      await wrong(pay.id, 0xc206);
      await wrong(null, 0xc207);
      const archived = await later.categories.archive(food.id, food.version);
      await wrong(archived.id, 0xc208);
      assert(
        (await later.transactions.get(input.transactionId))?.version === 1,
        'a rejected annotate changed the record',
      );
      await reopened.close();
    },
  ],
  [
    'annotate: a note can change on a record whose category was archived; transfers too (ADR-020)',
    async (open, db) => {
      const store = await open(db);
      const { wallets, transactions, categories } = repos(store, 0xc400);
      const cash = await wallets.create(newWallet('Cash', 10000));
      const bank = await wallets.create(newWallet('Bank', 0));
      const old = await categories.create({ kind: 'expense', name: 'Old' });
      const input = { ...expenseInput(0xc500, cash.id, 100), categoryId: old.id };
      await transactions.record(input, uuid(0xc501));
      await categories.archive(old.id, old.version);
      const noted = await transactions.annotate(
        { transactionId: input.transactionId, categoryId: old.id, note: 'n', priority: 'normal' },
        0,
        uuid(0xc502),
      );
      assert(noted.note === 'n' && noted.categoryId === old.id, 'note on an archived category');

      const fee = { transactionId: uuid(0xc511), amountMinor: 5, categoryId: uuid(0xc512) };
      const transfer = {
        transferId: uuid(0xc510),
        sourceWalletId: cash.id,
        destinationWalletId: bank.id,
        sourceAmountMinor: 700,
        destinationAmountMinor: 700,
        rate: null,
        note: 'first',
        fee,
        ...WHEN,
      };
      await transactions.recordTransfer(transfer, uuid(0xc513));
      const before = (await wallets.entries(cash.id)).length;
      const saved = await transactions.annotateTransfer(
        { transferId: transfer.transferId, note: 'second' },
        0,
        uuid(0xc514),
      );
      assert(saved.transfer.note === 'second' && saved.transfer.version === 1, 'transfer note');
      assert(saved.fee?.version === 0, 'the fee stays as it was');
      assert((await wallets.entries(cash.id)).length === before, 'a note posted entries');
      const history = await transactions.revisions(transfer.transferId);
      assert(history.length === 1 && history[0]?.earlier.note === 'first', 'transfer history');
      await rejectsWith(
        () =>
          transactions.annotate(
            {
              transactionId: fee.transactionId,
              categoryId: fee.categoryId,
              note: 'x',
              priority: null,
            },
            0,
            uuid(0xc515),
          ),
        'VALIDATION_ERROR',
      );
      await store.close();
    },
  ],
  [
    'record links: idempotent, tombstoned, restored, validated, and never touch the ledger (ADR-020)',
    async (open, db) => {
      const store = await open(db);
      const { wallets, links } = repos(store, 0xc600);
      const cash = await wallets.create(newWallet('Cash', 10000));
      const revisionBefore = await ledgerRevision(store);
      const input = {
        sourceType: 'transaction',
        sourceId: uuid(0xc700),
        linkType: 'attributedTo',
        targetType: 'person',
        targetId: uuid(0xc701),
        shareBp: null,
        shareMinor: null,
      };
      const first = await links.link(input);
      assert(first.version === 0 && first.deletedAt === null, 'new link');
      const twice = await links.link(input);
      assert(twice.id === first.id && twice.version === 0, 'linking again changed the record');
      assert((await links.listBySource(input.sourceId)).length === 1, 'one link by source');
      assert((await links.listByTarget(input.targetId)).length === 1, 'one link by target');
      assert((await links.listBySource(input.targetId)).length === 0, 'the other direction');

      const shared = await links.link({ ...input, shareBp: 5000 });
      assert(shared.id === first.id && shared.version === 1, 'a new share is a change');
      assert(shared.shareBp === 5000, 'the share is kept');
      await store.close();

      const reopened = await open(db);
      const later = repos(reopened, 0xc800);
      const retried = await later.links.link({ ...input, shareBp: 5000 });
      assert(retried.id === first.id && retried.version === 1, 'retry after a restart');

      const gone = await later.links.unlink(first.id);
      assert(gone.deletedAt !== null && gone.version === 2, 'unlink leaves a tombstone');
      assert((await later.links.listBySource(input.sourceId)).length === 0, 'tombstone hidden');
      assert((await later.links.unlink(first.id)).version === 2, 'unlinking twice changes nothing');
      const stored = await reopened.transaction((tx) =>
        tx.listLinks({ ownerId: OWNER, by: { sourceId: input.sourceId }, includeDeleted: true }),
      );
      assert(stored.length === 1, 'the tombstone stays stored');
      const back = await later.links.link({ ...input, shareMinor: 300 });
      assert(back.id === first.id && back.deletedAt === null && back.version === 3, 'link again');
      assert(back.shareMinor === 300 && back.shareBp === null, 'the share type can change');

      await rejectsWith(
        () => later.links.link({ ...input, shareBp: 5000, shareMinor: 300 }),
        'VALIDATION_ERROR',
      );
      await rejectsWith(
        () => later.links.link({ ...input, targetType: 'moonBase' }),
        'VALIDATION_ERROR',
      );
      await rejectsWith(() => later.links.unlink(uuid(0xc7ff)), 'NOT_FOUND');
      assert(
        (await ledgerRevision(reopened)) === revisionBefore,
        'links moved the ledger revision',
      );
      assert(
        walletBalance(await later.wallets.entries(cash.id), cash.id) === 10000,
        'links moved a balance',
      );
      await reopened.close();
    },
  ],
  [
    'UUID v5 gives the published result on this runtime, and link ids match it',
    async (open, db) => {
      const dns = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
      const id = uuidV5(dns, 'www.example.com');
      assert(id === '2ed6657d-e927-568b-95e1-2665a8aea6a2', `RFC 9562 example gave ${id}`);
      const store = await open(db);
      const input = {
        sourceType: 'transaction',
        sourceId: uuid(0xcb00),
        linkType: 'tagged',
        targetType: 'tag',
        targetId: uuid(0xcb01),
        shareBp: null,
        shareMinor: null,
      };
      const saved = await repos(store, 0xcc00).links.link(input);
      assert(saved.id === recordLinkId(OWNER, input), 'the stored id is the derived id');
      await store.close();
    },
  ],
  [
    'migration 9 leaves older data as it was, and refunds start empty',
    async (open, db, writeV1) => {
      const entry = {
        id: uuid(0xd900),
        ownerId: OWNER,
        createdAt: NOW,
        schemaVersion: 1,
        deviceId: DEVICE,
        ...WHEN,
        walletId: uuid(1),
        deltaMinor: 4321,
        currency: 'SAR',
        entryType: 'OPENING',
        sourceType: 'wallet',
        sourceId: uuid(1),
        reversesEntryId: null,
        affectsBalance: true,
        inReports: false,
      };
      const walletRow = {
        id: uuid(1),
        ownerId: OWNER,
        createdAt: NOW,
        updatedAt: NOW,
        schemaVersion: 1,
        version: 0,
        deletedAt: null,
        deviceId: DEVICE,
        name: 'Old',
        currency: 'SAR',
        archivedAt: null,
      };
      await writeV1(db, { wallets: [walletRow], categories: [], entries: [entry] });
      const store = await open(db);
      const { wallets, refunds } = repos(store, 0xda00);
      const stored = await wallets.entries(uuid(1));
      assert(JSON.stringify(stored[0]) === JSON.stringify(entry), 'the entry changed');
      assert((await refunds.list()).length === 0, 'refunds start empty');
      await store.close();
    },
  ],
  [
    'migration 8 leaves older data as it was, and the new tables start empty',
    async (open, db, writeV1) => {
      const walletRow = {
        id: uuid(1),
        ownerId: OWNER,
        createdAt: NOW,
        updatedAt: NOW,
        schemaVersion: 1,
        version: 0,
        deletedAt: null,
        deviceId: DEVICE,
        name: 'Old',
        currency: 'SAR',
        archivedAt: null,
      };
      const entry = {
        id: uuid(0xc900),
        ownerId: OWNER,
        createdAt: NOW,
        schemaVersion: 1,
        deviceId: DEVICE,
        ...WHEN,
        walletId: uuid(1),
        deltaMinor: 4321,
        currency: 'SAR',
        entryType: 'OPENING',
        sourceType: 'wallet',
        sourceId: uuid(1),
        reversesEntryId: null,
        affectsBalance: true,
        inReports: false,
      };
      await writeV1(db, { wallets: [walletRow], categories: [], entries: [entry] });
      const store = await open(db);
      const { wallets, links, transactions } = repos(store, 0xca00);
      const stored = await wallets.entries(uuid(1));
      assert(stored.length === 1 && walletBalance(stored, uuid(1)) === 4321, 'the balance changed');
      assert((await links.listBySource(uuid(1))).length === 0, 'links start empty');
      assert((await transactions.revisions(uuid(1))).length === 0, 'revisions start empty');
      await store.close();
    },
  ],
  [
    'daily totals: follow every commit, roll back with it, and rebuild when behind (ADR-037)',
    async (open, db) => {
      const store = await open(db);
      await store.transaction(async (tx) => {
        await tx.put('wallets', wallet(1), null);
        await tx.put('wallets', wallet(2), null);
      });
      const ledger = new LedgerStore(store, OWNER, idsFrom(0xc100));
      const allEntries = () =>
        store.transaction(
          async (tx) => (await tx.listEntries({ ownerId: OWNER, limit: 9999 })).items,
        );
      const stored = () => store.transaction((tx) => tx.listWalletDayTotals(OWNER));
      const sameAsLedger = async (step: string) => {
        const expected = walletDayTotalsOf(await allEntries());
        const sorted = (await stored()).sort((a, b) =>
          `${a.walletId}${a.localDate}` < `${b.walletId}${b.localDate}` ? -1 : 1,
        );
        assert(JSON.stringify(sorted) === JSON.stringify(expected), `totals differ: ${step}`);
      };
      const apply = async (c: LedgerCommand) => {
        const result = await ledger.apply(await ledger.load(), c);
        assert(result.status === 'committed', `not committed: ${c.type}`);
      };
      await apply(opening(1, 10000));
      await apply(opening(2, 500));
      await sameAsLedger('openings');
      await apply(expense(0xc001, 1, 700));
      await sameAsLedger('an expense');
      const earlier = {
        ...WHEN,
        occurredAt: '2026-10-05T09:00:00.000Z',
        occurredLocalDate: '2026-10-05',
      };
      const backDated = command('transaction.record', {
        transactionId: uuid(0xc002),
        kind: 'expense',
        walletId: uuid(1),
        categoryId: null,
        amountMinor: 300,
        note: null,
        priority: null,
        affectsBalance: false,
        inReports: true,
        ...earlier,
      });
      await apply(backDated);
      await sameAsLedger('a back-dated entry that does not affect the balance');
      const day = (await stored()).find((t) => t.localDate === '2026-10-05');
      assert(day?.balanceDeltaMinor === 0 && day.entryCount === 1, 'it counts, with no balance');
      await apply(command('transaction.void', { transactionId: uuid(0xc001) }, 0));
      await sameAsLedger('a void');
      const balance = balanceFromDayTotals(await stored(), uuid(1));
      assert(balance === walletBalance(await allEntries(), uuid(1)), 'the balance differs');
      assert(balance === 10000, 'the void restored the balance');

      // A failed transaction leaves entries and totals as they were.
      const before = JSON.stringify(await stored());
      const entry = (await allEntries())[0];
      assert(entry !== undefined, 'an entry exists');
      await store
        .transaction(async (tx) => {
          await tx.appendEntries([{ ...entry, id: uuid(0xc0ff) }]);
          throw new Error('stop');
        })
        .catch(() => undefined);
      assert(JSON.stringify(await stored()) === before, 'a failed commit changed the totals');

      // Behind the ledger: empty, as after the migration, or missing one entry.
      await store.transaction((tx) => tx.replaceWalletDayTotals(OWNER, []));
      const rebuilt = await store.transaction((tx) => readWalletDayTotals(tx, OWNER));
      assert(balanceFromDayTotals(rebuilt, uuid(1)) === 10000, 'the rebuild is wrong');
      await sameAsLedger('after a rebuild');
      await store.transaction((tx) => tx.replaceWalletDayTotals(OWNER, rebuilt.slice(1)));
      await store.transaction((tx) => readWalletDayTotals(tx, OWNER));
      await sameAsLedger('after rebuilding a partial table');

      // Rows survive a restart, and new entries add to them.
      await store.close();
      const again = await open(db);
      const after = await again.transaction((tx) => tx.listWalletDayTotals(OWNER));
      assert(after.length === rebuilt.length, 'the totals did not survive a restart');
      await again.close();
    },
  ],
  [
    'daily totals: filled after the migration; entries read by wallet and by record (ADR-037)',
    async (open, db, writeV1) => {
      const old = (id: number, walletId: number, deltaMinor: number, sourceId: number) => ({
        id: uuid(id),
        ownerId: OWNER,
        createdAt: NOW,
        schemaVersion: 1,
        deviceId: DEVICE,
        ...WHEN,
        walletId: uuid(walletId),
        deltaMinor,
        currency: 'SAR',
        entryType: 'ADJUSTMENT',
        sourceType: 'wallet',
        sourceId: uuid(sourceId),
        reversesEntryId: null,
        affectsBalance: true,
        inReports: false,
      });
      const v1Wallet = (n: number) => ({
        ...wallet(n),
        type: undefined,
        icon: undefined,
        sortOrder: undefined,
      });
      await writeV1(db, {
        wallets: [v1Wallet(1), v1Wallet(2)],
        categories: [],
        entries: [old(0xc200, 1, 100, 1), old(0xc201, 2, 40, 2), old(0xc202, 1, -30, 1)],
      });
      const store = await open(db);
      const empty = await store.transaction((tx) => tx.listWalletDayTotals(OWNER));
      assert(empty.length === 0, 'the migration leaves the totals to the first read');
      const totals = await store.transaction((tx) => readWalletDayTotals(tx, OWNER));
      assert(balanceFromDayTotals(totals, uuid(1)) === 70, 'wallet 1 is wrong after the fill');
      assert(balanceFromDayTotals(totals, uuid(2)) === 40, 'wallet 2 is wrong after the fill');

      const read = (o: { walletId?: string; sourceId?: string; after?: string | null }) =>
        store.transaction((tx) => tx.listEntries({ ownerId: OWNER, limit: 1, ...o }));
      const first = await read({ walletId: uuid(1) });
      assert(first.items[0]?.id === uuid(0xc200) && first.next !== null, 'first page by wallet');
      const second = await read({ walletId: uuid(1), after: first.next });
      assert(second.items[0]?.id === uuid(0xc202) && second.next === null, 'next page by wallet');
      const bySource = await read({ sourceId: uuid(2) });
      assert(bySource.items[0]?.id === uuid(0xc201) && bySource.next === null, 'page by record');
      const otherOwner = await store.transaction((tx) =>
        tx.listEntries({ ownerId: uuid(0xfff), walletId: uuid(1) }),
      );
      assert(otherOwner.items.length === 0, "another owner's entries stay hidden");
      await store.close();
    },
  ],
  [
    'recurring: one occurrence per date, lookups by rule and status, posted with its entries in one commit (ADR-016, ADR-027)',
    async (open, db) => {
      let store = await open(db);
      let r = repos(store, 0xe100);
      const wallet = await r.wallets.create(newWallet('Cash', 100000));
      const { rule, version } = await r.recurring.createRule(
        {
          title: ' Rent ',
          postingMode: 'confirm',
          timeZone: 'Asia/Riyadh',
          sourceTemplateId: null,
        },
        {
          effectiveFrom: '2026-11-01',
          defaults: {
            type: 'expense',
            amountMinor: 3000,
            walletId: wallet.id,
            destinationWalletId: null,
            destinationAmountMinor: null,
            categoryId: uuid(0xca7),
            priority: null,
            note: null,
            excludeFromBalance: false,
            feeMinor: null,
          },
          schedule: {
            frequency: 'monthly',
            interval: 1,
            weekdays: [],
            dayOfMonth: 1,
            month: null,
            anchorDate: '2026-11-01',
            localTime: '09:00',
            end: { kind: 'none' },
          },
        },
      );
      assert(rule.title === 'Rent' && rule.status === 'active', 'rule fields');
      const occurrence = (date: string) => ({
        id: occurrenceIdOf(rule.id, date),
        ruleId: rule.id,
        scheduledDate: date,
        versionId: version.id,
      });
      const pending = (date: string) =>
        r.recurring.addOccurrence({ ...occurrence(date), status: 'pending', blockedReason: null });
      await pending('2026-12-01');
      await pending('2026-11-01');
      assert(!(await pending('2026-11-01')).created, 'a second copy of a date was created');
      const byRule = await r.recurring.occurrencesOf(rule.id);
      assert(
        byRule.map((o) => o.scheduledDate).join() === '2026-11-01,2026-12-01',
        'occurrences in date order',
      );
      assert((await r.recurring.occurrencesIn('pending')).length === 2, 'two pending');
      const latest = await r.recurring.latestOf(rule.id, { withCount: true });
      assert(latest.last?.scheduledDate === '2026-12-01' && latest.count === 2, 'latest and count');

      const posting = (date: string) => ({
        type: 'transaction.record' as const,
        payload: {
          ...expenseInput(0, wallet.id, 3000),
          transactionId: postingIdsOf(occurrenceIdOf(rule.id, date)).transactionId,
          origin: 'recurring' as const,
          occurredAt: `${date}T06:00:00.000Z`,
          occurredLocalDate: date,
        },
      });
      const posted = await r.recurring.post(occurrence('2026-11-01'), posting('2026-11-01'));
      assert(posted.status === 'posted' && posted.version === 1, 'occurrence marked posted');
      const entryId = entryIdsOf(occurrenceIdOf(rule.id, '2026-11-01')).newId();
      const after = await r.wallets.entries(wallet.id);
      assert(
        after.some((e) => e.id === entryId),
        'the entry id is derived from the occurrence',
      );

      // After a restart the same posting replays: nothing more is written.
      await store.close();
      store = await open(db);
      r = repos(store, 0xe200);
      await r.recurring.post(occurrence('2026-11-01'), posting('2026-11-01'));
      assert((await r.wallets.entries(wallet.id)).length === after.length, 'posted twice');
      assert((await r.recurring.occurrencesIn('pending')).length === 1, 'one left pending');

      // A skipped occurrence cannot post, and the failed commit leaves no entry behind.
      const left = (await r.recurring.occurrencesIn('pending'))[0]!;
      await r.recurring.skip(left.id, left.version);
      await rejectsWith(
        () => r.recurring.post(occurrence('2026-12-01'), posting('2026-12-01')),
        'VALIDATION_ERROR',
      );
      assert((await r.wallets.entries(wallet.id)).length === after.length, 'a failed post wrote');
      const skipped = await r.recurring.getOccurrence(left.id);
      assert(skipped?.status === 'skipped', 'still skipped');

      // Stopping cancels pending ones in the same transaction; posted ones stay.
      await pending('2027-01-01');
      const current = (await r.recurring.getRule(rule.id))!;
      await r.recurring.updateRule(
        rule.id,
        current.version,
        { status: 'stopped' },
        {
          cancelPending: true,
        },
      );
      const statuses = (await r.recurring.occurrencesOf(rule.id)).map((o) => o.status).join();
      assert(statuses === 'posted,skipped,cancelled', `statuses after stop: ${statuses}`);
      await rejectsWith(
        () => r.recurring.updateRule(rule.id, current.version, { title: 'x' }),
        'VERSION_CONFLICT',
      );
      await store.close();
    },
  ],
  [
    'migration 11 leaves older data as it was, and the recurring tables start empty',
    async (open, db, writeV1) => {
      const entry = {
        id: uuid(0xe300),
        ownerId: OWNER,
        createdAt: NOW,
        schemaVersion: 1,
        deviceId: DEVICE,
        ...WHEN,
        walletId: uuid(1),
        deltaMinor: 4321,
        currency: 'SAR',
        entryType: 'OPENING',
        sourceType: 'wallet',
        sourceId: uuid(1),
        reversesEntryId: null,
        affectsBalance: true,
        inReports: false,
      };
      const walletRow = {
        id: uuid(1),
        ownerId: OWNER,
        createdAt: NOW,
        updatedAt: NOW,
        schemaVersion: 1,
        version: 0,
        deletedAt: null,
        deviceId: DEVICE,
        name: 'Old',
        currency: 'SAR',
        archivedAt: null,
      };
      await writeV1(db, { wallets: [walletRow], categories: [], entries: [entry] });
      const store = await open(db);
      const { wallets, recurring } = repos(store, 0xe400);
      const stored = await wallets.entries(uuid(1));
      assert(JSON.stringify(stored) === JSON.stringify([entry]), 'the entry changed');
      assert((await recurring.listRules()).length === 0, 'rules start empty');
      assert((await recurring.occurrencesIn('pending')).length === 0, 'occurrences start empty');
      await store.close();
    },
  ],
  [
    'export status: records count since the last export, and an export restarts it (EP-027)',
    async (open, db) => {
      const store = await open(db);
      const { wallets, transactions } = repos(store, 0xe600);
      const settings = new SettingsRepository(store);
      assert(
        JSON.stringify(await settings.exportStatus()) ===
          JSON.stringify({ lastExportAt: null, sinceExport: 0 }),
        'no export yet',
      );
      const wallet = await wallets.create(newWallet('Cash', 1000), uuid(0xe6f0));
      await transactions.record(expenseInput(0xe6f1, wallet.id, 100), uuid(0xe6f2));
      assert((await settings.exportStatus()).sinceExport === 1, 'one record since');
      await settings.markExported(NOW);
      assert(
        JSON.stringify(await settings.exportStatus()) ===
          JSON.stringify({ lastExportAt: NOW, sinceExport: 0 }),
        'an export restarts the count',
      );
      await store.close();
    },
  ],
  [
    'exchange rates: one live rate per pair, version checks, delete and set again (EP-030)',
    async (open, db) => {
      const store = await open(db);
      const { rates } = repos(store, 0xe500);
      const usd = {
        currency: 'USD',
        quoteCurrency: 'SAR',
        rate: '3.75',
        setOn: '2026-11-03',
      } as const;
      const first = await rates.set(usd, null);
      assert(first.version === 0 && first.source === 'manual', 'a new rate starts at version 0');
      await rejectsAny(() => rates.set(usd, null), 'VERSION_CONFLICT');
      const changed = await rates.set({ ...usd, rate: '3.76', setOn: '2026-11-04' }, 0);
      assert(changed.id === first.id && changed.version === 1, 'setting a pair again changes it');
      await rejectsAny(() => rates.set({ ...usd, rate: '3.7' }, 0), 'VERSION_CONFLICT');
      await rejectsAny(() => rates.set({ ...usd, quoteCurrency: 'USD' }, null), 'VALIDATION_ERROR');
      await rates.set({ ...usd, currency: 'EUR', rate: '4.1' }, null);
      const listed = await rates.list();
      assert(
        JSON.stringify(listed.map((r) => [r.currency, r.rate])) ===
          JSON.stringify([
            ['EUR', '4.1'],
            ['USD', '3.76'],
          ]),
        `unexpected list ${JSON.stringify(listed.map((r) => r.currency))}`,
      );
      await rejectsAny(() => rates.delete(first.id, 0), 'VERSION_CONFLICT');
      await rates.delete(first.id, 1);
      assert((await rates.list()).length === 1, 'a deleted rate is hidden');
      await rejectsAny(() => rates.delete(first.id, 2), 'NOT_FOUND');
      const back = await rates.set(usd, null);
      assert(back.id === first.id && back.version === 3, 'a deleted pair comes back as itself');
      assert(back.createdAt === first.createdAt && back.deletedAt === null, 'kept its creation');
      assert((await ledgerRevision(store)) === null, 'rates never touch the ledger');
      await store.close();
    },
  ],
  [
    'backup: replaceAll copies a snapshot exactly and a failed replace changes nothing (EP-028)',
    async (open, db) => {
      const source = await open(`${db}-a`);
      const { wallets, transactions, profile } = repos(source, 0xb000);
      await profile.createWithDefaults({
        name: null,
        locale: 'en',
        baseCurrency: 'SAR',
        timeZone: 'Asia/Riyadh',
      });
      const cash = await wallets.create(newWallet('Cash', 20000));
      await transactions.record(expenseInput(0xb100, cash.id, 5000), uuid(0xb101));
      await transactions.revise(expenseInput(0xb100, cash.id, 7000), 0, uuid(0xb102));
      await source.transaction((tx) => tx.setMeta('setting.example', 'kept'));
      const snapshot = await source.snapshot();
      assert(snapshot.entries.length === 4, 'opening, original, reversal and replacement');
      assert(snapshot.commands.length >= 2, 'processed commands are copied');

      const target = await open(`${db}-b`);
      const other = repos(target, 0xc000);
      const stray = await other.wallets.create(newWallet('Stray', 100));
      await target.replaceAll(snapshot);
      const copy = await target.snapshot();
      const { ['ledger.revision']: copiedRevision, ...copiedMeta } = copy.meta;
      const { ['ledger.revision']: sourceRevision, ...sourceMeta } = snapshot.meta;
      assert(JSON.stringify(copy.records) === JSON.stringify(snapshot.records), 'same records');
      assert(JSON.stringify(copy.entries) === JSON.stringify(snapshot.entries), 'same entries');
      assert(JSON.stringify(copy.commands) === JSON.stringify(snapshot.commands), 'commands');
      assert(JSON.stringify(copiedMeta) === JSON.stringify(sourceMeta), 'same meta');
      assert(Number(copiedRevision) > Number(sourceRevision ?? '0'), 'revision moves on');
      const restored = repos(target, 0xd000);
      assert((await restored.wallets.get(stray.id)) === null, 'replaced, not merged (D6)');
      assert(
        walletBalance(await restored.wallets.entries(cash.id), cash.id) === 13000,
        'balance equals the ledger',
      );
      const totals = await target.transaction((tx) => readWalletDayTotals(tx, OWNER));
      assert(balanceFromDayTotals(totals, cash.id) === 13000, 'daily totals are rebuilt');
      await restored.transactions.record(expenseInput(0xb200, cash.id, 1000), uuid(0xb201));
      await rejectsAny(
        () => target.transaction((tx) => tx.appendEntries([snapshot.entries[0]!])),
        'VALIDATION_ERROR',
      );

      const before = JSON.stringify(await target.snapshot());
      const broken = { ...snapshot, entries: [...snapshot.entries, { id: 'not-an-entry' }] };
      let failed = false;
      try {
        await target.replaceAll(broken as typeof snapshot);
      } catch {
        failed = true;
      }
      assert(failed, 'an invalid row fails the restore');
      assert(JSON.stringify(await target.snapshot()) === before, 'nothing changed');
      await source.close();
      await target.close();
    },
  ],
  [
    'sync outbox (EP-021): records only on a linked profile, in the commit transaction, kept out of backups',
    async (open, db) => {
      const raw = await open(db);
      const store = recordingStore(raw, idsFrom(0xe700));
      const { wallets, transactions, profile } = repos(store, 0xe710);
      const cloud = new CloudStateRepository(store, idsFrom(0xe7a0));
      const outbox = async () =>
        (await raw.transaction((tx) => tx.listSyncItems('outbox'))).map(
          (i) => i.data as OutboxItem,
        );
      await profile.createWithDefaults({
        name: null,
        locale: 'en',
        baseCurrency: 'SAR',
        timeZone: 'Asia/Riyadh',
      });
      const wallet = await wallets.create(newWallet('Cash', 1000), uuid(0xe7f0));
      assert((await outbox()).length === 0, 'an unlinked profile queued changes');

      await cloud.setLink({
        userId: uuid(0xe7f1),
        email: 'test@example.test',
        profileId: OWNER,
        linkedAt: NOW,
        awaitingData: false,
      });
      const baseline = await outbox();
      assert(
        baseline.length > 0 && baseline.every((i) => i.change.kind === 'baseline'),
        'no baseline queued',
      );
      const uploaded = baseline.flatMap((i) =>
        i.change.records.map((r) => `${r.table}:${r.record.id}`),
      );
      assert(uploaded.includes(`wallets:${wallet.id}`), 'the wallet is not in the baseline');
      assert(!uploaded.includes(`profile:${OWNER}`), 'case A uploads the profile row on its own');

      await transactions.record(expenseInput(0xe7f2, wallet.id, 100), uuid(0xe7f3));
      const [change] = (await outbox()).slice(baseline.length);
      assert(change?.change.command?.type === 'transaction.record', 'the command was not kept');
      assert(
        change.change.entries.length === 1 && change.change.ids.length === 1,
        'entries or ids missing',
      );
      assert(
        change.change.records.some((r) => r.table === 'transactions' && r.baseVersion === null),
        'record missing',
      );

      // A failed commit queues nothing: the outbox item is in the same transaction.
      const failed = await store
        .transaction(async (tx) => {
          await tx.put(
            'wallets',
            { ...wallet, name: 'Changed', version: wallet.version + 1 },
            wallet.version,
          );
          throw new Error('stop');
        })
        .catch(() => 'rolled back');
      assert(failed === 'rolled back', 'the transaction did not fail');
      assert(
        (await outbox()).length === baseline.length + 1,
        'a rolled-back write queued a change',
      );

      const snapshot = await raw.snapshot();
      assert(
        !Object.keys(snapshot.meta).some((k) => k.startsWith('cloud.')),
        'sync state is in the backup',
      );

      await raw.transaction((tx) => tx.putSyncItem('conflict', 'wallets:x', { at: 1 }));
      await cloud.setLink(null);
      assert((await outbox()).length === 0, 'removing the link kept the outbox');
      const left = await raw.transaction(async (tx) => ({
        conflicts: await tx.listSyncItems('conflict'),
        cursor: await tx.getMeta(CURSOR_META),
      }));
      assert(
        left.conflicts.length === 0 && left.cursor === '0',
        'parked rows or the cursor were kept',
      );
      await wallets.update(wallet.id, { name: 'Again' }, wallet.version);
      assert((await outbox()).length === 0, 'a profile no longer linked queued a change');

      await raw.transaction((tx) => tx.putSyncItem('holding', 'future:1', { table: 'future' }));
      await raw.replaceAll(snapshot);
      assert(
        (await raw.transaction((tx) => tx.listSyncItems('holding'))).length === 0,
        'a restore kept sync rows',
      );
      await raw.close();
    },
  ],
  [
    'people: create, retry, update, archive and restore (EP-016)',
    async (open, db) => {
      const store = await open(db);
      const { people } = repos(store, 0x710000);
      const input = {
        name: 'Khalid',
        phone: '+966 50 000 0000',
        note: null,
        groupKey: 'friends' as const,
        customGroup: null,
      };
      const created = await people.create(uuid(0x7101), input);
      const again = await people.create(uuid(0x7101), { ...input, name: 'Other' });
      assert(again.name === 'Khalid' && again.version === 0, 'a retried create changed the person');
      const same = await people.update(created.id, input, 0);
      assert(same.version === 0, 'a save with no change wrote a version');
      const renamed = await people.update(created.id, { ...input, name: 'Khalid A.' }, 0);
      assert(renamed.version === 1, 'an update did not raise the version');
      await rejectsWith(() => people.update(created.id, input, 0), 'VERSION_CONFLICT');
      const archived = await people.archive(created.id, 1);
      assert(archived.archivedAt !== null, 'archive did not set archivedAt');
      const restored = await people.restore(created.id, 2);
      assert(restored.archivedAt === null, 'restore did not clear archivedAt');
      const listed = await people.list();
      assert(listed.length === 1 && listed[0]?.name === 'Khalid A.', 'list is wrong');
      await rejectsWith(
        () => people.create(uuid(0x7102), { ...input, groupKey: 'family', customGroup: 'Work' }),
        'VALIDATION_ERROR',
      );
      await store.close();
    },
  ],
  [
    'debts: AT-08, overpayment, payment void and write-off persist (EP-016)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x720000);
      const cash = await r.wallets.create(newWallet('Cash', 100000));
      const debtId = uuid(0x7201);
      await r.debts.open(
        {
          debtId,
          direction: 'receivable',
          personId: null,
          counterpartyName: 'Khalid',
          principalMinor: 50000,
          currency: 'SAR',
          cash: null,
          dueDate: null,
          note: null,
          ...WHEN,
        },
        uuid(0x7202),
      );
      const balance = async () => walletBalance(await r.wallets.entries(cash.id), cash.id);
      assert((await balance()) === 100000, 'opening a debt without cash moved money');
      const payment = (n: number, principalMinor: number) => ({
        settlementId: uuid(n),
        debtId,
        walletId: cash.id,
        movementId: uuid(n + 1),
        principalMinor,
        interest: null,
        excess: null,
        note: null,
        ...WHEN,
      });
      const first = await r.debts.settle(payment(0x7210, 20000), uuid(0x7212));
      await r.debts.settle(payment(0x7210, 20000), uuid(0x7212));
      assert((await r.debts.settlementsOf(debtId)).length === 1, 'a retried payment posted twice');
      assert((await balance()) === 120000, 'AT-08: the wallet did not rise by 200');
      await rejectsWith(
        () => r.debts.settle(payment(0x7220, 30001), uuid(0x7222)),
        'VALIDATION_ERROR',
      );
      await r.debts.voidSettlement(first.id, 0, uuid(0x7230));
      assert((await balance()) === 100000, 'voiding the payment left its movement');
      const debt = await r.debts.get(debtId);
      assert(debt !== null, 'debt is missing');
      const written = await r.debts.writeOff(debtId, WHEN, debt.version, uuid(0x7240));
      assert(written.writeOff?.amountMinor === 50000, 'write-off amount is wrong');
      assert((await balance()) === 100000, 'a write-off moved money');
      const settlements = await r.debts.listSettlements();
      assert(
        settlements.length === 1 && settlements[0]?.status === 'void',
        'the voided payment is not kept',
      );
      await store.close();
    },
  ],
  [
    'goals: wallet rules, set-aside entries, complete, reopen and delete; no money moves (EP-095)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x730000);
      const trip = await r.wallets.create(newWallet('Trip', 300000));
      const cash = await r.wallets.create(newWallet('Cash', 50000));
      const usd = await r.wallets.create({ ...newWallet('Dollars'), currency: 'USD' });
      const rejectsRule = async (work: () => Promise<unknown>, rule: string) => {
        try {
          await work();
        } catch (error) {
          assert(
            error instanceof GoalRuleError && error.rule === rule,
            `expected ${rule}, got ${error instanceof Error ? error.message : String(error)}`,
          );
          return;
        }
        throw new Error(`expected ${rule}, but it succeeded`);
      };
      const revisionBefore = await ledgerRevision(store);
      const linked = {
        name: 'Trip',
        currency: 'SAR' as const,
        targetMinor: 500000,
        targetDate: '2027-06-30',
        source: 'wallets' as const,
        walletIds: [trip.id],
      };
      const goal = await r.goals.create(uuid(0x7301), linked);
      const again = await r.goals.create(uuid(0x7301), { ...linked, name: 'Other' });
      assert(again.name === 'Trip' && again.version === 0, 'a retried create changed the goal');
      // D3: only wallets in the goal's currency. D4: one active goal per wallet.
      await rejectsRule(
        () => r.goals.create(uuid(0x7302), { ...linked, walletIds: [usd.id] }),
        'walletCurrency',
      );
      await rejectsRule(
        () => r.goals.create(uuid(0x7303), { ...linked, name: 'Car', walletIds: [trip.id] }),
        'walletInUse',
      );
      await rejectsRule(
        () => r.goals.create(uuid(0x7304), { ...linked, walletIds: [uuid(0x73ff)] }),
        'walletMissing',
      );
      // D2: currency and source are fixed once saved.
      await rejectsRule(
        () => r.goals.update(goal.id, { ...linked, source: 'manual', walletIds: [] }, 0),
        'fixed',
      );
      const same = await r.goals.update(goal.id, linked, 0);
      assert(same.version === 0, 'a save with no change wrote a version');
      const both = await r.goals.update(goal.id, { ...linked, walletIds: [trip.id, cash.id] }, 0);
      assert(both.version === 1 && both.walletIds.length === 2, 'linking a wallet failed');
      await rejectsWith(() => r.goals.update(goal.id, linked, 0), 'VERSION_CONFLICT');
      // D7: completing frees the wallets; reopening is refused while another goal uses them.
      const done = await r.goals.complete(goal.id, 1);
      assert(done.completedAt !== null, 'complete did not set completedAt');
      const car = await r.goals.create(uuid(0x7305), {
        ...linked,
        name: 'Car',
        walletIds: [cash.id],
      });
      await rejectsRule(() => r.goals.reopen(goal.id, 2), 'walletInUse');
      await r.goals.update(car.id, { ...linked, name: 'Car', walletIds: [] }, 0);
      const reopened = await r.goals.reopen(goal.id, 2);
      assert(reopened.completedAt === null, 'reopen did not clear completedAt');

      // D5: set-aside entries, never below zero; none on a goal that follows wallets.
      const manual = await r.goals.create(uuid(0x7310), {
        ...linked,
        name: 'Gift',
        targetMinor: 100000,
        targetDate: null,
        source: 'manual',
        walletIds: [],
      });
      await rejectsRule(
        () =>
          r.goals.addEntry(uuid(0x7311), goal.id, {
            amountMinor: 1,
            date: '2026-11-19',
            note: null,
          }),
        'notManual',
      );
      const added = await r.goals.addEntry(uuid(0x7312), manual.id, {
        amountMinor: 30000,
        date: '2026-11-19',
        note: 'Bonus',
      });
      await r.goals.addEntry(uuid(0x7312), manual.id, {
        amountMinor: 1,
        date: '2026-11-19',
        note: null,
      });
      assert((await r.goals.entriesOf(manual.id)).length === 1, 'a retried entry was added twice');
      await rejectsRule(
        () =>
          r.goals.addEntry(uuid(0x7313), manual.id, {
            amountMinor: -30001,
            date: '2026-11-20',
            note: null,
          }),
        'belowZero',
      );
      await r.goals.addEntry(uuid(0x7314), manual.id, {
        amountMinor: -10000,
        date: '2026-11-20',
        note: null,
      });
      await rejectsRule(() => r.goals.deleteEntry(added.id, 0), 'belowZero');
      assert((await r.goals.listEntries()).length === 2, 'listEntries is wrong');

      // Delete tombstones the goal and its entries; nothing reached the ledger.
      await r.goals.delete(manual.id, 0);
      assert((await r.goals.get(manual.id)) === null, 'a deleted goal is still read');
      assert((await r.goals.entriesOf(manual.id)).length === 0, 'its entries are still read');
      const rows = await store.transaction((tx) => readAll(tx, 'goal_entries', OWNER));
      assert(
        rows.every((e) => e.deletedAt !== null),
        'an entry was not tombstoned',
      );
      assert((await r.goals.list()).map((g) => g.name).join() === 'Trip,Car', 'list is wrong');
      assert((await ledgerRevision(store)) === revisionBefore, 'a goal action touched the ledger');
      assert(
        walletBalance(await r.wallets.entries(trip.id), trip.id) === 300000,
        'a goal changed a balance',
      );
      await store.close();
    },
  ],
  [
    'tags: one tag per name, renames keep the id, delete removes its links; no money moves (EP-039)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x740000);
      const cash = await r.wallets.create(newWallet('Cash', 50000));
      const spent = await r.transactions.record(expenseInput(0x7401, cash.id, 1200), uuid(0x7409));
      const revisionBefore = await ledgerRevision(store);
      // D4: the same name in any case or spacing is one tag, with a derived id.
      const travel = await r.tags.create('  Travel ');
      assert(travel.name === 'Travel' && travel.id === tagId(OWNER, 'travel'), 'tag id is wrong');
      const again = await r.tags.create('TRAVEL');
      assert(again.id === travel.id && again.version === 0, 'the same name made a second tag');
      const arabic = await r.tags.create('سفر   العائلة');
      assert(arabic.name === 'سفر العائلة', 'an Arabic name was not cleaned');
      await rejectsWith(() => r.tags.create(' '), 'VALIDATION_ERROR');
      await rejectsWith(() => r.tags.create('x'.repeat(41)), 'VALIDATION_ERROR');
      // A rename keeps the id and is refused onto a name in use; a case change is allowed.
      const work = await r.tags.create('Work');
      try {
        await r.tags.rename(work.id, 'travel', 0);
        throw new Error('a rename onto a name in use succeeded');
      } catch (error) {
        assert(
          error instanceof TagNameInUseError && error.existingId === travel.id,
          'the rename was not refused with the tag in use',
        );
      }
      const lower = await r.tags.rename(travel.id, 'travel', 0);
      assert(lower.id === travel.id && lower.version === 1, 'a case change failed');
      const renamed = await r.tags.rename(travel.id, 'Trips', 1);
      assert(renamed.id === travel.id && renamed.name === 'Trips', 'a rename changed the id');
      // The renamed tag holds Travel's derived id: a new Travel takes the next one.
      const newTravel = await r.tags.create('Travel');
      assert(newTravel.id !== travel.id && newTravel.name === 'Travel', 'new Travel is wrong');
      assert(
        (await r.tags.list()).map((t) => t.name).join() === 'Travel,Trips,Work,سفر العائلة',
        'list is wrong',
      );
      // Delete tombstones the tag and its links in one write; the transaction stays as it was.
      const link = {
        sourceType: 'transaction',
        sourceId: spent.id,
        linkType: 'tagged',
        targetType: 'tag',
        shareBp: null,
        shareMinor: null,
      };
      await r.links.link({ ...link, targetId: travel.id });
      await r.links.link({ ...link, targetId: work.id });
      await rejectsWith(() => r.tags.delete(travel.id, 0), 'VERSION_CONFLICT');
      await r.tags.delete(travel.id, 2);
      assert((await r.tags.get(travel.id)) === null, 'a deleted tag is still read');
      const live = (await r.links.listBySource(spent.id)).filter((l) => l.deletedAt === null);
      assert(live.length === 1 && live[0]?.targetId === work.id, 'the wrong links were removed');
      // Making a deleted tag's name again brings it back under its id.
      await r.tags.delete(work.id, 0);
      const back = await r.tags.create('WORK');
      assert(back.id === work.id && back.version === 2, 'a deleted tag did not come back');
      assert(back.name === 'WORK', 'a returning tag kept its old name');
      const after = await r.transactions.get(spent.id);
      assert(after?.version === 0 && after.amountMinor === 1200, 'a tag changed the transaction');
      assert((await ledgerRevision(store)) === revisionBefore, 'a tag action touched the ledger');
      await store.close();
    },
  ],
  [
    'merchants and products: one per name, renames keep the id, delete removes links (EP-045)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x7a0000);
      const cash = await r.wallets.create(newWallet('Cash', 50000));
      const spent = await r.transactions.record(expenseInput(0x7a01, cash.id, 1500), uuid(0x7a09));
      const revisionBefore = await ledgerRevision(store);
      const shop = await r.merchants.create({ name: '  Al  Danube ', note: null, rating: null });
      assert(shop.name === 'Al Danube', 'a merchant name was not cleaned');
      assert(shop.id === merchantId(OWNER, 'aldanube'), 'merchant id is wrong');
      const again = await r.merchants.create({ name: 'ALDANUBE', note: 'x', rating: 5 });
      assert(again.id === shop.id && again.version === 0, 'the same name made a second merchant');
      assert((await r.merchants.findByName('al danube'))?.id === shop.id, 'findByName missed it');
      await rejectsWith(
        () => r.merchants.create({ name: ' ', note: null, rating: null }),
        'VALIDATION_ERROR',
      );
      await rejectsWith(
        () => r.merchants.create({ name: 'Shop', note: null, rating: 6 }),
        'VALIDATION_ERROR',
      );
      const other = await r.merchants.create({ name: 'Panda', note: null, rating: null });
      try {
        await r.merchants.update(other.id, { name: 'al danube', note: null, rating: null }, 0);
        throw new Error('a rename onto a name in use succeeded');
      } catch (error) {
        assert(
          error instanceof NameInUseError && error.existingId === shop.id,
          'the rename was not refused with the merchant in use',
        );
      }
      const rated = await r.merchants.update(
        shop.id,
        { name: 'Al Danube', note: ' ok ', rating: 4 },
        0,
      );
      assert(rated.version === 1 && rated.note === 'ok' && rated.rating === 4, 'edit is wrong');
      const same = await r.merchants.update(
        shop.id,
        { name: 'Al Danube', note: 'ok', rating: 4 },
        1,
      );
      assert(same.version === 1, 'an unchanged save wrote a version');
      await r.links.link({
        sourceType: 'transaction',
        sourceId: spent.id,
        linkType: 'atMerchant',
        targetType: 'merchant',
        targetId: shop.id,
        shareBp: null,
        shareMinor: null,
      });
      await rejectsWith(() => r.merchants.delete(shop.id, 0), 'VERSION_CONFLICT');
      await r.merchants.delete(shop.id, 1);
      assert((await r.merchants.get(shop.id)) === null, 'a deleted merchant is still read');
      const live = (await r.links.listBySource(spent.id)).filter((l) => l.deletedAt === null);
      assert(live.length === 0, 'the merchant link stayed');
      assert((await r.merchants.list()).map((m) => m.name).join() === 'Panda', 'list is wrong');
      // Products: one per name and brand.
      const milk = await r.products.create({ name: 'Milk', brand: 'Almarai', defaultUnit: 'l' });
      const milk2 = await r.products.create({
        name: ' milk ',
        brand: 'ALMARAI',
        defaultUnit: null,
      });
      assert(milk2.id === milk.id && milk2.defaultUnit === 'l', 'the same product made a second');
      const plain = await r.products.create({ name: 'Milk', brand: ' ', defaultUnit: null });
      assert(plain.id !== milk.id && plain.brand === null, 'an empty brand was kept');
      await rejectsWith(
        () => r.products.update(plain.id, { name: 'MILK', brand: 'almarai', defaultUnit: null }, 0),
        'VALIDATION_ERROR',
      );
      const edited = await r.products.update(
        milk.id,
        { name: 'Milk', brand: 'Almarai', defaultUnit: 'ml' },
        0,
      );
      assert(edited.version === 1 && edited.defaultUnit === 'ml', 'product edit is wrong');
      await r.products.delete(plain.id, 0);
      assert((await r.products.list()).length === 1, 'a deleted product is still listed');
      const after = await r.transactions.get(spent.id);
      assert(after?.version === 0 && after.amountMinor === 1500, 'a merchant changed the record');
      assert((await ledgerRevision(store)) === revisionBefore, 'a merchant touched the ledger');
      await store.close();
    },
  ],
  [
    'events: create, edit, archive and delete with links and participants; no money moves (EP-039)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x750000);
      const cash = await r.wallets.create(newWallet('Cash', 50000));
      const spent = await r.transactions.record(expenseInput(0x7501, cash.id, 900), uuid(0x7509));
      const friend = await r.people.create(uuid(0x7502), {
        name: 'Friend',
        phone: null,
        note: null,
        groupKey: null,
        customGroup: null,
      });
      const revisionBefore = await ledgerRevision(store);
      const input = {
        name: 'Summer trip',
        startDate: '2027-07-01',
        endDate: '2027-07-10',
        note: null,
        budgetMinor: 500000,
        budgetCurrency: 'SAR' as const,
      };
      const trip = await r.events.create(uuid(0x7510), input);
      const again = await r.events.create(uuid(0x7510), { ...input, name: 'Other' });
      assert(again.name === 'Summer trip' && again.version === 0, 'a retried create changed it');
      await rejectsWith(
        () => r.events.create(uuid(0x7511), { ...input, endDate: '2027-06-30' }),
        'VALIDATION_ERROR',
      );
      await rejectsWith(
        () => r.events.create(uuid(0x7512), { ...input, budgetCurrency: null }),
        'VALIDATION_ERROR',
      );
      const same = await r.events.update(trip.id, input, 0);
      assert(same.version === 0, 'a save with no change wrote a version');
      const edited = await r.events.update(trip.id, { ...input, endDate: null }, 0);
      assert(edited.version === 1 && edited.endDate === null, 'an edit failed');
      await rejectsWith(() => r.events.update(trip.id, input, 0), 'VERSION_CONFLICT');
      const archived = await r.events.archive(trip.id, 1);
      assert(archived.archivedAt !== null, 'archive did not set archivedAt');
      const restored = await r.events.restore(trip.id, 2);
      assert(restored.archivedAt === null, 'restore did not clear archivedAt');
      const party = await r.events.create(uuid(0x7520), {
        ...input,
        name: 'Party',
        startDate: '2027-08-01',
        endDate: null,
        budgetMinor: null,
        budgetCurrency: null,
      });
      assert(
        (await r.events.list()).map((e) => e.name).join() === 'Party,Summer trip',
        'list is wrong',
      );
      // Delete tombstones the event, the links to it and its participants.
      await r.links.link({
        sourceType: 'transaction',
        sourceId: spent.id,
        linkType: 'forEvent',
        targetType: 'event',
        targetId: trip.id,
        shareBp: null,
        shareMinor: null,
      });
      await r.links.link({
        sourceType: 'event',
        sourceId: trip.id,
        linkType: 'hasParticipant',
        targetType: 'person',
        targetId: friend.id,
        shareBp: null,
        shareMinor: null,
      });
      await r.events.delete(trip.id, 3);
      assert((await r.events.get(trip.id)) === null, 'a deleted event is still read');
      const links = [
        ...(await r.links.listBySource(spent.id)),
        ...(await r.links.listBySource(trip.id)),
      ];
      assert(links.length === 0, 'a link to or from the event stayed');
      const rows = await store.transaction((tx) => readAll(tx, 'record_links', OWNER));
      assert(rows.length === 2 && rows.every((l) => l.deletedAt !== null), 'no link tombstones');
      assert((await r.events.get(party.id)) !== null, 'another event was touched');
      assert((await r.people.get(friend.id))?.archivedAt === null, 'the person was touched');
      const after = await r.transactions.get(spent.id);
      assert(after?.version === 0 && after.amountMinor === 900, 'an event changed a transaction');
      assert((await ledgerRevision(store)) === revisionBefore, 'an event touched the ledger');
      await store.close();
    },
  ],
  [
    'dashboard preferences: one record per form factor, derived id, kept on reopen (EP-053)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x740000);
      const prefs = r.dashboardPreferences;
      assert((await prefs.get('main', 'phone')) === null, 'a record exists before any change');
      const input = {
        dashboardId: 'main',
        formFactor: 'phone' as const,
        sections: [
          { id: 'goals', visible: true, order: 0 },
          { id: 'fromANewerApp', visible: false, order: 1 },
        ],
        defaultPeriod: 'week' as const,
        defaultCurrency: 'USD' as const,
      };
      const saved = await prefs.set(input, null);
      assert(saved.version === 0, 'the first save is not version 0');
      assert(
        saved.id === dashboardPreferencesId(saved.ownerId, 'main', 'phone'),
        'the id is not derived from profile, dashboard and form factor',
      );
      await rejectsWith(() => prefs.set(input, null), 'VERSION_CONFLICT');
      const desktop = await prefs.set({ ...input, formFactor: 'desktop' }, null);
      assert(desktop.id !== saved.id, 'phone and desktop share a record');
      await rejectsWith(
        () => prefs.set({ ...input, sections: [input.sections[0]!, input.sections[0]!] }, 0),
        'VALIDATION_ERROR',
      );
      await prefs.set({ ...input, defaultPeriod: 'month' }, 0);
      await store.close();
      const reopened = repos(await open(db), 0x740000);
      const read = await reopened.dashboardPreferences.get('main', 'phone');
      assert(read?.version === 1 && read.defaultPeriod === 'month', 'the change was not kept');
      assert(
        read.sections.some((s) => s.id === 'fromANewerApp'),
        'a section from a newer app was dropped',
      );
    },
  ],
  [
    'profile settings: one record per profile, derived id, fields kept, kept on reopen (EP-103)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x741000);
      assert((await r.profileSettings.get()) === null, 'a record exists before any change');
      const first = await r.profileSettings.change({ weekStart: 6 });
      assert(first.version === 0, 'the first change is not version 0');
      assert(
        first.id === profileSettingsId(first.ownerId),
        'the id is not derived from the profile',
      );
      assert(
        first.hijri === null && first.approachingPercent === null,
        'an unchanged setting is not left null',
      );
      const second = await r.profileSettings.change({ hijri: true });
      assert(second.version === 1 && second.weekStart === 6, 'a change dropped another setting');
      await rejectsWith(
        () => r.profileSettings.change({ approachingPercent: 52 }),
        'VALIDATION_ERROR',
      );
      await store.close();
      const reopened = repos(await open(db), 0x741000);
      const read = await reopened.profileSettings.get();
      assert(read?.weekStart === 6 && read.hijri === true, 'the settings were not kept');
    },
  ],
  [
    'debt schedules: a version and its items saved together, derived ids, never posts (EP-038)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x750000);
      const debtId = uuid(0x7501);
      await r.debts.open(
        {
          debtId,
          direction: 'payable',
          personId: null,
          counterpartyName: 'Bank',
          principalMinor: 30000,
          currency: 'SAR',
          cash: null,
          dueDate: null,
          note: null,
          ...WHEN,
        },
        uuid(0x7502),
      );
      const revisionBefore = await ledgerRevision(store);
      const input = {
        debtId,
        number: 1,
        effectiveDate: '2026-11-01',
        frequency: 'monthly' as const,
        reason: 'created' as const,
        repaidBeforeMinor: 0,
        items: [
          { dueDate: '2026-12-01', expectedPrincipalMinor: 10000, expectedInterestMinor: 500 },
          { dueDate: '2027-01-01', expectedPrincipalMinor: 10000, expectedInterestMinor: null },
          { dueDate: '2027-02-01', expectedPrincipalMinor: 10000, expectedInterestMinor: null },
        ],
      };
      const version = await r.debtSchedules.saveVersion(input);
      assert(version.id === scheduleVersionIdOf(debtId, 1), 'the version id is not derived');
      await rejectsWith(() => r.debtSchedules.saveVersion(input), 'VERSION_CONFLICT');
      await rejectsWith(
        () => r.debtSchedules.saveVersion({ ...input, debtId: uuid(0x7599), number: 1 }),
        'NOT_FOUND',
      );
      assert((await ledgerRevision(store)) === revisionBefore, 'a schedule touched the ledger');
      await store.close();
      const reopened = repos(await open(db), 0x750000);
      const { versions, items } = await reopened.debtSchedules.listFor(debtId);
      assert(versions.length === 1 && versions[0]?.itemCount === 3, 'the version was not kept');
      assert(
        items.length === 3 &&
          items.every((i) => i.versionId === version.id) &&
          items.some((i) => i.id === scheduleItemIdOf(version.id, 2)),
        'the items were not kept with derived ids',
      );
    },
  ],
  [
    'ADR-048: an atomic Return, forgiveness, and charges on money lent persist (EP-104, EP-105)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x760000);
      const cash = await r.wallets.create(newWallet('Cash', 100000));
      const balance = async () => walletBalance(await r.wallets.entries(cash.id), cash.id);
      const debtId = uuid(0x7601);
      const purchaseId = uuid(0x7602);
      await r.debts.createFinancedPurchase(
        {
          transactionId: purchaseId,
          debtId,
          walletId: cash.id,
          categoryId: uuid(0x7603),
          amountMinor: 120000,
          note: null,
          priority: null,
          personId: null,
          counterpartyName: 'Shop',
          dueDate: null,
          reminderDaysBefore: null,
          debtNote: null,
          downPayment: {
            settlementId: uuid(0x7604),
            movementId: uuid(0x7605),
            walletId: cash.id,
            amountMinor: 20000,
          },
          charges: [],
          ...WHEN,
        },
        uuid(0x7606),
      );
      assert((await balance()) === 80000, 'the down payment did not move cash');
      const owedNow = async () => {
        const debt = await r.debts.get(debtId);
        assert(debt !== null, 'debt is missing');
        return { debt, owed: outstandingOf(debt, await r.debts.settlementsOf(debtId)) };
      };
      const giveBack = (n: number, walletMinor: number, debtMinor: number, owed: number) => ({
        returnId: uuid(n),
        transactionId: purchaseId,
        wallet: {
          refundId: uuid(n + 1),
          walletId: cash.id,
          amountMinor: walletMinor,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
        },
        debt: { refundId: uuid(n + 2), amountMinor: debtMinor },
        note: null,
        expectedOwedMinor: owed,
        expectedRefundedMinor: 0,
        ...WHEN,
      });
      // Atomic: the debt part is too large, so the valid wallet part is not written either.
      const before = await owedNow();
      const entriesBefore = (await r.wallets.entries(cash.id)).length;
      await rejectsWith(
        () =>
          r.debts.returnFinancedPurchase(
            giveBack(0x7610, 5000, 100001, before.owed),
            before.debt.version,
            uuid(0x7614),
          ),
        'VALIDATION_ERROR',
      );
      assert((await r.refunds.listForOriginal(purchaseId)).length === 0, 'a refused part was kept');
      assert((await r.wallets.entries(cash.id)).length === entriesBefore, 'an entry was kept');
      // The plan example: 200 to the wallet and 1,000 off what is owed.
      await r.debts.returnFinancedPurchase(
        giveBack(0x7620, 20000, 100000, before.owed),
        before.debt.version,
        uuid(0x7624),
      );
      await r.debts.returnFinancedPurchase(
        giveBack(0x7620, 20000, 100000, before.owed),
        before.debt.version,
        uuid(0x7624),
      );
      const refunds = await r.refunds.listForOriginal(purchaseId);
      assert(refunds.length === 2, 'a retried Return posted twice');
      assert((await balance()) === 100000, 'the wallet part did not return the cash');
      const after = await owedNow();
      assert(after.owed === 0, 'the debt part did not lower what is owed');
      assert(after.debt.schemaVersion === 3, 'the debt is not at schema version 3');
      const offDebt = refunds.find((x) => x.againstDebtId === debtId);
      assert(
        offDebt !== undefined && !offDebt.affectsBalance && offDebt.schemaVersion === 2,
        'the debt part is not stored as a no-cash refund',
      );
      await r.refunds.void(offDebt.id, offDebt.version, uuid(0x7630));
      assert((await owedNow()).owed === 100000, 'voiding the debt part did not owe it again');
      assert((await balance()) === 100000, 'voiding the debt part moved cash');

      // Forgiveness, then its cancel, on the same debt.
      const f = await owedNow();
      const forgiven = await r.debts.forgive(
        {
          debtId,
          forgivenessId: uuid(0x7640),
          amountMinor: 30000,
          reason: null,
          expectedOwedMinor: f.owed,
          ...WHEN,
        },
        f.debt.version,
        uuid(0x7641),
      );
      assert(forgiven.forgiveness?.length === 1, 'the forgiveness was not kept');
      assert((await owedNow()).owed === 70000, 'forgiveness did not lower what is owed');
      const cancelled = await r.debts.cancelForgiveness(
        { debtId, forgivenessId: uuid(0x7640) },
        forgiven.version,
        uuid(0x7642),
      );
      assert(cancelled.forgiveness?.[0]?.cancelledAt !== null, 'the cancel was not recorded');
      assert((await owedNow()).owed === 100000, 'the cancel did not owe it again');

      // Money lent with a late fee: principal repaid, then the fee alone, as income.
      const lentId = uuid(0x7650);
      await r.debts.open(
        {
          debtId: lentId,
          direction: 'receivable',
          personId: null,
          counterpartyName: 'Sara',
          principalMinor: 10000,
          currency: 'SAR',
          cash: null,
          dueDate: null,
          note: null,
          ...WHEN,
        },
        uuid(0x7651),
      );
      const lent = await r.debts.addLentCharge(
        {
          debtId: lentId,
          chargeId: uuid(0x7652),
          kind: 'latePayment',
          amountMinor: 500,
          note: null,
          ...WHEN,
        },
        0,
        uuid(0x7653),
      );
      assert(lent.lentCharges?.length === 1, 'the charge was not kept');
      await r.debts.settle(
        {
          settlementId: uuid(0x7660),
          debtId: lentId,
          walletId: cash.id,
          movementId: uuid(0x7661),
          principalMinor: 10000,
          interest: null,
          excess: null,
          note: null,
          ...WHEN,
        },
        uuid(0x7662),
      );
      const fee = await r.debts.settle(
        {
          settlementId: uuid(0x7670),
          debtId: lentId,
          walletId: cash.id,
          movementId: null,
          principalMinor: 0,
          interest: null,
          charge: { transactionId: uuid(0x7671), amountMinor: 500, categoryId: uuid(0x7672) },
          excess: null,
          note: null,
          ...WHEN,
        },
        uuid(0x7673),
      );
      assert(fee.movementId === null && fee.chargeMinor === 500, 'the fee payment is wrong');
      assert(fee.schemaVersion === 2, 'the fee payment is not at schema version 2');
      assert((await balance()) === 110500, 'the payments did not reach the wallet');
      const lentNow = await r.debts.get(lentId);
      assert(
        lentNow !== null && outstandingOf(lentNow, await r.debts.settlementsOf(lentId)) === 0,
        'the money lent is not settled',
      );
      // EP-113 (ADR-049): 2 of the fee given back; found by its debt in either adapter.
      const chargeBack = {
        debtId: lentId,
        chargeId: uuid(0x7652),
        refundId: uuid(0x7690),
        walletId: cash.id,
        amountMinor: 200,
        parts: [
          {
            paymentId: fee.id,
            amountMinor: 200,
            expectedPaidMinor: 500,
            expectedReturnedMinor: 0,
          },
        ],
        note: null,
        ...WHEN,
      };
      await r.debts.returnCharge(chargeBack, uuid(0x7691));
      await r.debts.returnCharge(chargeBack, uuid(0x7691));
      assert((await balance()) === 110300, 'the return did not leave the wallet once');
      const returned = await r.refunds.listAgainstDebt(lentId);
      assert(
        returned.length === 1 && returned[0]?.returnsIncome === true,
        'the return is not found by its debt',
      );
      // P2: cancelling the payment would leave the return above what it paid.
      await rejectsWith(() => r.debts.voidSettlement(fee.id, 0, uuid(0x7692)), 'VALIDATION_ERROR');
      assert((await balance()) === 110300, 'a refused cancel moved cash');
      await r.refunds.void(returned[0].id, returned[0].version, uuid(0x7693));
      assert((await balance()) === 110500, 'voiding the return did not restore the wallet');
      await r.debts.voidSettlement(fee.id, 0, uuid(0x7680));
      assert((await balance()) === 110000, 'voiding the fee payment left its income');
      await store.close();
    },
  ],
  [
    'member budgets and cards: idempotent create, rules, archive; nothing posts (Batch 11)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0x790000);
      const cash = await r.wallets.create(newWallet('Cash', 50000));
      const bank = await r.wallets.create({ ...newWallet('Bank', 10000), type: 'bank' });
      const visa = await r.wallets.create({ ...newWallet('Visa'), type: 'credit' });
      const ali = await r.people.create(uuid(0x7901), {
        name: 'Ali',
        phone: null,
        note: null,
        groupKey: null,
        customGroup: null,
      });
      const sara = await r.people.create(uuid(0x7902), {
        name: 'Sara',
        phone: null,
        note: null,
        groupKey: null,
        customGroup: null,
      });
      const store2 = await r.wallets.create({ ...newWallet('Store card'), type: 'credit' });
      const entriesBefore = (await r.ledger.load()).state.entries.length;
      const budget = {
        personId: ali.id,
        name: 'Ali',
        currency: 'SAR' as const,
        limitMinor: 10000,
        categoryIds: [],
        period: 'month' as const,
      };
      const b = await r.memberBudgets.create(uuid(0x7910), budget);
      const again = await r.memberBudgets.create(uuid(0x7910), { ...budget, name: 'Other' });
      assert(again.name === 'Ali' && again.version === 0, 'a retried create changed the budget');
      await rejectsAny(
        () => r.memberBudgets.create(uuid(0x7911), { ...budget, personId: uuid(0x79ff) }),
        'NOT_FOUND',
      );
      const same = await r.memberBudgets.update(b.id, budget, 0);
      assert(same.version === 0, 'an unchanged save made a new version');
      const archived = await r.memberBudgets.archive(b.id, 0);
      assert(archived.archivedAt !== null, 'archive did not archive');
      assert((await r.memberBudgets.list()).length === 0, 'an archived budget is listed');
      assert(
        (await r.memberBudgets.list({ includeArchived: true })).length === 1,
        'the archived budget is lost',
      );

      const card = {
        walletId: bank.id,
        kind: 'debit' as const,
        nickname: 'Mada',
        network: 'mada' as const,
        last4: '1234',
        expiryMonth: 1,
        expiryYear: 2030,
      };
      const c = await r.cards.create(uuid(0x7920), card);
      await r.cards.create(uuid(0x7921), { ...card, nickname: 'Second' });
      assert((await r.cards.list()).length === 2, 'a wallet must hold several cards');
      await rejectsAny(
        () => r.cards.create(uuid(0x7922), { ...card, walletId: cash.id }),
        'VALIDATION_ERROR',
      );
      await rejectsAny(
        () => r.cards.create(uuid(0x7923), { ...card, kind: 'credit' }),
        'VALIDATION_ERROR',
      );
      await rejectsAny(
        () => r.cards.create(uuid(0x7924), { ...card, nickname: '4111111111111111' }),
        'VALIDATION_ERROR',
      );
      await r.cards.create(uuid(0x7925), { ...card, walletId: visa.id, kind: 'credit' });
      await rejectsAny(
        () => r.wallets.update(bank.id, { type: 'cash' }, bank.version),
        'VALIDATION_ERROR',
      );
      // Option A (2026-12-12): bank details and terms are their own record, one per wallet.
      await rejectsAny(
        () => r.walletDetails.set(cash.id, { creditLimitMinor: 1000 }),
        'VALIDATION_ERROR',
      );
      await rejectsAny(() => r.walletDetails.set(uuid(0x79ff), { bankName: 'X' }), 'NOT_FOUND');
      const visaBefore = await r.wallets.get(visa.id);
      const terms = await r.walletDetails.set(visa.id, {
        creditLimitMinor: 500000,
        statementDay: 5,
        paymentDueDay: 25,
        bankName: 'Bank A',
      });
      assert(terms.creditLimitMinor === 500000 && terms.statementDay === 5, 'terms not saved');
      const unchanged = await r.walletDetails.set(visa.id, {
        statementDay: 5,
        bankName: ' Bank A ',
      });
      assert(unchanged.version === terms.version, 'an unchanged save wrote the details');
      const cleared = await r.walletDetails.set(visa.id, { bankName: null });
      assert(cleared.bankName === null && cleared.id === terms.id, 'null did not clear the field');
      assert(
        JSON.stringify(await r.wallets.get(visa.id)) === JSON.stringify(visaBefore),
        'details changed the wallet record',
      );
      assert(
        (await store.transaction((tx) => readAll(tx, 'wallet_details', OWNER))).length === 1,
        'a wallet must have at most one details record',
      );
      // Credit terms go with the credit type: changing the type clears them in the same write.
      await r.walletDetails.set(store2.id, { creditLimitMinor: 1000, bankName: 'Shop' });
      await r.wallets.update(store2.id, { type: 'bank' }, store2.version);
      const left = await r.walletDetails.get(store2.id);
      assert(
        left?.creditLimitMinor === null && left.bankName === 'Shop',
        'a type change left the credit terms or dropped the bank name',
      );
      const archivedCard = await r.cards.archive(c.id, c.version);
      assert(archivedCard.archivedAt !== null, 'card archive did not archive');
      assert((await r.cards.get(c.id)) !== null, 'an archived card must stay readable');

      const aliBefore = JSON.stringify(await r.people.get(ali.id));
      const first = await r.household.setSelf(ali.id);
      const second = await r.household.setSelf(sara.id);
      assert(first.id === second.id, 'a profile must have one household record');
      assert((await r.household.selfPersonId()) === sara.id, 'the mark did not move');
      assert(
        JSON.stringify(await r.people.get(ali.id)) === aliBefore,
        'the mark changed a person record',
      );
      await rejectsAny(() => r.household.setSelf(uuid(0x79fe)), 'NOT_FOUND');

      assert(
        (await r.ledger.load()).state.entries.length === entriesBefore,
        'a budget, card, term or mark posted entries',
      );
      await store.close();
    },
  ],
  [
    'purchases from several wallets and receipts: scoped commits and lookups (EP-017)',
    async (open, db) => {
      const store = await open(db);
      await store.transaction(async (tx) => {
        await tx.put('wallets', wallet(1), null);
        await tx.put('wallets', wallet(2), null);
      });
      const ledger = new LedgerStore(store, OWNER, idsFrom(0xd100), {
        compareWithFullLedger: true,
      });
      const commit = async (c: LedgerCommand) => {
        const result = await ledger.commit(c);
        assert(result.status !== 'rejected', `${c.type} rejected: ${JSON.stringify(result)}`);
        return result;
      };
      await commit(opening(1, 10000));
      await commit(opening(2, 10000));
      const group = uuid(0xd001);
      const p1 = uuid(0xd002);
      const p2 = uuid(0xd003);
      const record = command('group.record', {
        groupId: group,
        categoryId: null,
        allocations: [
          { categoryId: uuid(0xd010), amountMinor: 700, note: null },
          { categoryId: uuid(0xd011), amountMinor: 301, note: null },
        ],
        payments: [
          { transactionId: p1, walletId: uuid(1), amountMinor: 600 },
          { transactionId: p2, walletId: uuid(2), amountMinor: 401 },
        ],
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
      });
      await commit(record);
      assert((await ledger.commit(record)).status === 'replayed', 'a retry must replay');
      const payments = () =>
        store.transaction((tx) => tx.listGroupPayments({ ownerId: OWNER, subjectId: group }));
      assert(
        JSON.stringify((await payments()).map((t) => t.id)) === JSON.stringify([p1, p2]),
        'a purchase must find its payments',
      );
      const totals = await store.transaction((tx) => readWalletDayTotals(tx, OWNER));
      assert(
        balanceFromDayTotals(totals, uuid(1)) === 9400 &&
          balanceFromDayTotals(totals, uuid(2)) === 9599,
        'each wallet pays its part',
      );
      // One payment changed on its own stays in its purchase (D9).
      await commit(command('transaction.void', { transactionId: p2 }, 0));
      await commit(
        command('group.annotate', {
          groupId: group,
          categoryId: uuid(0xd010),
          payments: [{ transactionId: p1, expectedVersion: 0 }],
        }),
      );
      await commit(
        command(
          'group.void',
          { groupId: group, payments: [{ transactionId: p1, expectedVersion: 1 }] },
          0,
        ),
      );
      const after = await payments();
      assert(
        after.every((t) => t.status === 'void'),
        'voiding the purchase voids every payment',
      );
      const stored = await store.transaction((tx) => tx.get('transaction_groups', group));
      assert(stored?.status === 'void' && stored.version === 1, 'the group is voided with them');

      const receipt = {
        id: uuid(0xd020),
        ownerId: OWNER,
        createdAt: NOW,
        updatedAt: NOW,
        schemaVersion: 1,
        version: 0,
        deletedAt: null,
        deviceId: DEVICE,
        transactionId: null,
        groupId: group,
        merchantName: 'Shop',
        receiptDate: '2026-11-01',
        invoiceNumber: null,
        currency: 'SAR' as const,
        pricesIncludeTax: true,
        status: 'draft' as const,
        lines: [],
      };
      await store.transaction((tx) => tx.put('receipts', receipt, null));
      const found = await store.transaction((tx) =>
        tx.listReceiptsFor({ ownerId: OWNER, subjectId: group }),
      );
      assert(found.length === 1 && found[0]?.id === receipt.id, 'a purchase must find its receipt');
      await rejectsWith(
        () =>
          store.transaction((tx) =>
            tx.put('receipts', { ...receipt, id: uuid(0xd021), transactionId: p1 }, null),
          ),
        'VALIDATION_ERROR',
      );
      await store.close();
    },
  ],
  [
    'assets: cash through their own commands, valuations post nothing (EP-042)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0xe000);
      await store.transaction(async (tx) => {
        await tx.put('wallets', wallet(1), null);
        await tx.put('wallets', wallet(2), null);
      });
      const balanceOf = async (walletId: string) =>
        balanceFromDayTotals(
          await store.transaction((tx) => readWalletDayTotals(tx, OWNER)),
          walletId,
        );
      const asset = uuid(0xe001);
      const buy = uuid(0xe002);
      const sell = uuid(0xe003);
      const acquire = {
        assetId: asset,
        name: 'Car',
        kind: 'vehicle' as const,
        currency: 'SAR' as const,
        valueMinor: 5000,
        ownershipBasisPoints: 10000,
        note: null,
        cash: { walletId: uuid(1), movementId: buy, amountMinor: 5200 },
        ...WHEN,
      };
      const key = uuid(0xe0f0);
      await r.assets.acquire(acquire, key);
      await r.assets.acquire(acquire, key);
      assert((await balanceOf(uuid(1))) === -5200, 'the purchase lowers the wallet once');
      const entries = async () => (await r.ledger.load()).state.entries.length;
      const before = await entries();
      await r.assets.addValuation(uuid(0xe010), {
        assetId: asset,
        date: '2026-11-05',
        valueMinor: 4800,
        note: null,
      });
      await r.assets.addOwnership(uuid(0xe011), {
        assetId: asset,
        date: '2026-11-05',
        basisPoints: 5000,
        note: null,
      });
      assert((await entries()) === before, 'a valuation or ownership change posted entries');
      assert((await r.assets.listValuations()).length === 1, 'the valuation is kept');
      await rejectsAny(
        () =>
          r.assets.addValuation(uuid(0xe012), {
            assetId: asset,
            date: '2026-10-01',
            valueMinor: 1,
            note: null,
          }),
        'VALIDATION_ERROR',
      );
      await r.assets.revise(
        {
          assetId: asset,
          cash: { walletId: uuid(2), movementId: buy, amountMinor: 5100 },
          ...WHEN,
        },
        0,
        uuid(0xe0f1),
      );
      assert(
        (await balanceOf(uuid(1))) === 0 && (await balanceOf(uuid(2))) === -5100,
        'a fixed acquisition moves its cash',
      );
      await r.assets.dispose(
        {
          assetId: asset,
          kind: 'sold',
          sale: { walletId: uuid(1), movementId: sell, amountMinor: 6000 },
          note: null,
          ...WHEN,
        },
        1,
        uuid(0xe0f2),
      );
      assert((await balanceOf(uuid(1))) === 6000, 'a sale adds its proceeds');
      await rejectsAny(
        () =>
          r.assets.addValuation(uuid(0xe013), {
            assetId: asset,
            date: '2026-11-06',
            valueMinor: 1,
            note: null,
          }),
        'VALIDATION_ERROR',
      );
      await rejectsAny(() => r.assets.delete(asset, 2, uuid(0xe0f3)), 'VALIDATION_ERROR');
      await r.assets.reopen(asset, 2, uuid(0xe0f4));
      assert((await balanceOf(uuid(1))) === 0, 'reopening reverses the sale');

      const owned = uuid(0xe020);
      await r.assets.acquire({ ...acquire, assetId: owned, cash: null }, uuid(0xe0f5));
      await r.assets.addValuation(uuid(0xe021), {
        assetId: owned,
        date: '2026-11-05',
        valueMinor: 4000,
        note: null,
      });
      await r.assets.delete(owned, 0, uuid(0xe0f6));
      assert((await r.assets.get(owned))?.status === 'void', 'an asset with no cash is deleted');
      assert(
        (await r.assets.listValuations()).every((v) => v.assetId !== owned),
        'its valuations go with it',
      );
      await store.close();
    },
  ],
  [
    'financed assets: asset, down payment and debt in one commit; corrected with no cash (EP-117)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0xe800);
      await store.transaction((tx) => tx.put('wallets', wallet(1), null));
      const balanceOf = async () =>
        balanceFromDayTotals(
          await store.transaction((tx) => readWalletDayTotals(tx, OWNER)),
          uuid(1),
        );
      const asset = uuid(0xe801);
      const debtId = uuid(0xe802);
      const input = {
        assetId: asset,
        debtId,
        name: 'Car',
        kind: 'vehicle' as const,
        valueMinor: 100000,
        ownershipBasisPoints: 10000,
        note: null,
        currency: 'SAR' as const,
        priceMinor: 100000,
        downPayment: { walletId: uuid(1), movementId: uuid(0xe803), amountMinor: 20000 },
        personId: null,
        counterpartyName: 'Dealer',
        dueDate: null,
        debtNote: null,
        charges: [],
        ...WHEN,
      };
      await r.assets.acquireFinanced(input, uuid(0xe8f0));
      await r.assets.acquireFinanced(input, uuid(0xe8f0));
      assert((await balanceOf()) === -20000, 'only the down payment moves cash, once');
      const debt = await r.debts.get(debtId);
      assert(
        debt?.principalMinor === 80000 && debt.sourceAssetId === asset && debt.walletId === null,
        'the debt holds the financed principal with no cash',
      );
      assert(
        (await r.assets.get(asset))?.financing?.principalMinor === 80000,
        'the asset names its financing',
      );
      await rejectsAny(() => r.debts.void(debtId, 0, uuid(0xe8f1)), 'VALIDATION_ERROR');
      await r.debts.settle(
        {
          settlementId: uuid(0xe804),
          debtId,
          walletId: uuid(1),
          movementId: uuid(0xe805),
          principalMinor: 10000,
          interest: null,
          excess: null,
          note: null,
          ...WHEN,
        },
        uuid(0xe8f2),
      );
      assert((await balanceOf()) === -30000, 'a payment lowers the wallet');
      // A correction that saw no payment is refused; one that saw it is applied, with no cash.
      const correct = (expectedRepaidMinor: number, key: number) =>
        r.assets.correctFinanced(
          {
            assetId: asset,
            correctionId: uuid(key + 1),
            priceMinor: 90000,
            expectedRepaidMinor,
            ...WHEN,
          },
          0,
          uuid(key),
        );
      await rejectsAny(() => correct(0, 0xe810), 'VERSION_CONFLICT');
      await correct(10000, 0xe820);
      assert((await balanceOf()) === -30000, 'a correction moves no cash');
      assert((await r.debts.get(debtId))?.principalMinor === 70000, 'the debt was corrected');
      assert(
        (await r.assets.get(asset))?.financing?.principalMinor === 70000,
        'the asset cost follows',
      );
      await rejectsAny(() => r.assets.delete(asset, 1, uuid(0xe8f3)), 'VALIDATION_ERROR');
      await store.close();
    },
  ],
  [
    'assets part 2: part sales, selling costs, co-owners and damage (EP-042 part 2)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0xe100);
      await store.transaction(async (tx) => {
        await tx.put('wallets', wallet(1), null);
        await tx.put('wallets', wallet(2), null);
      });
      const balanceOf = async (walletId: string) =>
        balanceFromDayTotals(
          await store.transaction((tx) => readWalletDayTotals(tx, OWNER)),
          walletId,
        );
      const asset = uuid(0xe101);
      await r.assets.acquire(
        {
          assetId: asset,
          name: 'Land',
          kind: 'land',
          currency: 'SAR',
          valueMinor: 9000,
          ownershipBasisPoints: 10000,
          note: null,
          cash: { walletId: uuid(1), movementId: uuid(0xe102), amountMinor: 8000 },
          ...WHEN,
        },
        uuid(0xe1f0),
      );
      const entries = async () => (await r.ledger.load()).state.entries.length;
      const before = await entries();
      await r.assets.setDetails(
        {
          assetId: asset,
          totalCostMinor: 16000,
          historicalCostMinor: null,
          depreciation: null,
        },
        0,
        uuid(0xe1f1),
      );
      assert((await entries()) === before, 'details posted entries');
      const part = {
        assetId: asset,
        saleId: uuid(0xe103),
        basisPointsSold: 2500,
        heldBasisPoints: 10000,
        sale: { walletId: uuid(2), movementId: uuid(0xe104), amountMinor: 2900 },
        grossMinor: 3000,
        sellingCostsMinor: 100,
        note: null,
        ...WHEN,
      };
      await r.assets.sellPart(part, 1, uuid(0xe1f2));
      await r.assets.sellPart(part, 1, uuid(0xe1f2));
      assert((await balanceOf(uuid(2))) === 2900, 'a part sale adds its net proceeds once');
      const sold = await r.assets.get(asset);
      assert(sold?.schemaVersion === 2 && sold.partSales?.length === 1, 'stored at version 2');

      // A co-owner's share is checked against the user's on every date.
      await r.people.create(uuid(0xe105), {
        name: 'Sara',
        phone: null,
        note: null,
        groupKey: 'family',
        customGroup: null,
      });
      const co = (id: number, basisPoints: number, personId: string = uuid(0xe105)) =>
        r.assets.addOwnership(uuid(id), {
          assetId: asset,
          date: WHEN.occurredLocalDate,
          basisPoints,
          personId,
          note: null,
        });
      await rejectsAny(() => co(0xe110, 2501), 'VALIDATION_ERROR');
      await rejectsAny(() => co(0xe111, 1000, uuid(0xe1ff)), 'VALIDATION_ERROR');
      const share = await co(0xe112, 2500);
      assert(share.schemaVersion === 2 && share.personId === uuid(0xe105), 'a co-owner row');

      // A damage record posts nothing; a retried add adds one; edits check the version.
      const damage = {
        assetId: asset,
        date: WHEN.occurredLocalDate,
        description: 'Flood',
        note: null,
      };
      const added = await r.assets.saveEvent(uuid(0xe120), damage, null);
      await r.assets.saveEvent(uuid(0xe120), damage, null);
      assert((await r.assets.listEvents()).length === 1, 'one damage record');
      await r.assets.saveEvent(uuid(0xe120), { ...damage, note: 'Ground floor' }, added.version);
      await rejectsAny(
        () => r.assets.saveEvent(uuid(0xe120), damage, added.version),
        'VERSION_CONFLICT',
      );
      assert((await entries()) === before + 1, 'only the part sale posted');

      // Undo the part sale, then sell the rest with selling costs.
      await r.assets.undoPartSale(asset, part.saleId, 2, uuid(0xe1f3));
      assert((await balanceOf(uuid(2))) === 0, 'undoing a part sale reverses it');
      await r.assets.sellAll(
        {
          assetId: asset,
          sale: { walletId: uuid(2), movementId: uuid(0xe106), amountMinor: 9500 },
          grossMinor: 10000,
          sellingCostsMinor: 500,
          note: null,
          ...WHEN,
        },
        3,
        uuid(0xe1f4),
      );
      assert((await balanceOf(uuid(2))) === 9500, 'a sale adds the net');
      const done = await r.assets.get(asset);
      assert(
        done?.disposal?.grossMinor === 10000 && done.disposal.sellingCostsMinor === 500,
        'gross and costs are kept',
      );
      await store.close();
    },
  ],
  [
    'holdings: trades through their own commands, prices post nothing (EP-043)',
    async (open, db) => {
      const store = await open(db);
      const r = repos(store, 0xe200);
      await store.transaction(async (tx) => {
        await tx.put('wallets', wallet(1), null);
      });
      const balanceOf = async (walletId: string) =>
        balanceFromDayTotals(
          await store.transaction((tx) => readWalletDayTotals(tx, OWNER)),
          walletId,
        );
      const holding = uuid(0xe201);
      const trade = (id: number, grams: string, amountMinor: number) => ({
        holdingId: holding,
        tradeId: uuid(id),
        grams,
        enteredWeight: grams,
        enteredUnit: 'g' as const,
        cash: { walletId: uuid(1), movementId: uuid(id + 0x80), amountMinor },
        conversion: null,
        note: null,
        ...WHEN,
      });
      const buy = {
        ...trade(0xe202, '10', 2500),
        holding: {
          name: null,
          form: 'bar' as const,
          purity: { kind: 'fineness' as const, fineness: '999.9' },
          currency: 'SAR' as const,
          note: null,
        },
        purchase: { priceMinor: 2400, makingChargesMinor: 0, taxMinor: 100, feesMinor: 0 },
      };
      const key = uuid(0xe2f0);
      await r.holdings.buy(buy, key);
      await r.holdings.buy(buy, key);
      assert((await balanceOf(uuid(1))) === -2500, 'the purchase lowers the wallet once');
      assert((await r.holdings.listTrades()).length === 1, 'one trade');
      await rejectsAny(
        () =>
          r.holdings.sell(
            { ...trade(0xe203, '11', 3000), sale: { grossMinor: 3000, sellingCostsMinor: 0 } },
            uuid(0xe2f1),
          ),
        'VALIDATION_ERROR',
      );
      const sold = await r.holdings.sell(
        { ...trade(0xe204, '4', 1100), sale: { grossMinor: 1200, sellingCostsMinor: 100 } },
        uuid(0xe2f2),
      );
      assert((await balanceOf(uuid(1))) === -1400, 'the sale adds its net proceeds');
      await r.holdings.voidTrade(sold, uuid(0xe2f3));
      assert((await balanceOf(uuid(1))) === -2500, 'voiding reverses the sale');
      assert((await r.holdings.getTrade(sold.id))?.status === 'void', 'the voided trade is kept');
      await rejectsAny(() => r.holdings.delete(holding, 0, uuid(0xe2f4)), 'VALIDATION_ERROR');
      const price = await r.holdings.addPrice(uuid(0xe210), {
        form: 'bar',
        purity: { kind: 'fineness', fineness: '999.9' },
        unit: 'g',
        currency: 'SAR',
        priceMinor: 260,
        date: '2026-11-05',
        note: null,
      });
      await r.holdings.addPrice(uuid(0xe210), { ...price, note: null });
      assert((await r.holdings.listPrices()).length === 1, 'a retried price adds one');
      await r.holdings.deletePrice(price.id, 0);
      assert((await r.holdings.listPrices()).length === 0, 'the price is deleted');
      assert((await balanceOf(uuid(1))) === -2500, 'prices post nothing');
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
