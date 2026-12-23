// Real data-access repositories on an in-memory node:sqlite database, so wallet use cases
// are tested against the actual ledger (EP-009 done-when: balances reconcile).
import { DatabaseSync } from 'node:sqlite';
import {
  CategoryRepository,
  LedgerStore,
  ProfileRepository,
  BudgetRepository,
  SettingsRepository,
  CloudStateRepository,
  recordingStore,
  TemplateRepository,
  ExchangeRateRepository,
  RecurringRepository,
  MovementRepository,
  RefundRepository,
  PersonRepository,
  DebtRepository,
  RecordLinkRepository,
  AttachmentRepository,
  GoalRepository,
  ReceiptRepository,
  MerchantRepository,
  AssetRepository,
  HoldingRepository,
  ProductRepository,
  MemberBudgetRepository,
  PaymentCardRepository,
  WalletDetailsRepository,
  HouseholdRepository,
  TagRepository,
  EventRepository,
  DashboardPreferencesRepository,
  ProfileSettingsRepository,
  DebtScheduleRepository,
  MemoryPhotoFiles,
  TransactionRepository,
  WalletRepository,
  type LocalStore,
} from '@expense-planner/data-access';
import {
  openSqliteStore,
  type SqlDriver,
  type SqlValue,
} from '@expense-planner/data-access/sqlite';
import {
  ChangeEvents,
  createLocalProfile,
  startApp,
  type AppDeps,
  type ChangedEntity,
  type OpenProfile,
  type RegistryState,
} from '../src/index.ts';

function memoryDriver(): SqlDriver {
  const db = new DatabaseSync(':memory:');
  const later = <T>(work: () => T): Promise<T> => new Promise((resolve) => resolve(work()));
  return {
    exec: (sql) => later(() => db.exec(sql)),
    run: (sql, params: readonly SqlValue[] = []) =>
      later(() => Number(db.prepare(sql).run(...params).changes)),
    all: <T>(sql: string, params: readonly SqlValue[] = []) =>
      later(() => db.prepare(sql).all(...params) as T[]),
    close: () => later(() => db.close()),
  };
}

export const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** A clock that moves one second per reading, like a real one. */
function movingClock(start = Date.parse('2026-11-04T09:00:00.000Z')) {
  let ms = start;
  return { now: () => new Date((ms += 1000)).toISOString() };
}

export async function onboardedProfile(
  baseCurrency = 'SAR',
  timeZone = 'Asia/Riyadh',
  firstId = 1,
  /** Where the clock starts; a later start lets a test date records after today's fixtures. */
  clockStart = '2026-11-04T09:00:00.000Z',
) {
  let state: RegistryState = {
    deviceId: null,
    activeProfileId: null,
    pendingProfileId: null,
    language: null,
    theme: null,
    appLock: null,
    reminders: null,
  };
  const stores = new Map<string, LocalStore>();
  /** EP-094: each profile's photo bytes, erased with it. */
  const photoFiles = new Map<string, MemoryPhotoFiles>();
  let next = firstId;
  const ids = { newId: () => uuid(next++) };
  const clock = movingClock(Date.parse(clockStart));
  const events = new ChangeEvents();
  const emitted: (readonly ChangedEntity[])[] = [];
  events.subscribe((e) => emitted.push(e));
  const deps: AppDeps = {
    registry: {
      load: () => Promise.resolve({ ...state }),
      update: (patch) => {
        state = { ...state, ...patch };
        return Promise.resolve();
      },
    },
    opener: {
      async erase(profileId) {
        await stores
          .get(profileId)
          ?.close()
          .catch(() => undefined);
        stores.delete(profileId);
        photoFiles.delete(profileId);
      },
      async open(profileId, deviceId) {
        // As in the apps (EP-021): a linked profile queues every commit for sync.
        const store =
          stores.get(profileId) ?? recordingStore(await openSqliteStore(memoryDriver()), ids);
        stores.set(profileId, store);
        const files = photoFiles.get(profileId) ?? new MemoryPhotoFiles();
        photoFiles.set(profileId, files);
        const ctx = { ownerId: profileId, deviceId, ids, now: clock.now };
        const ledger = new LedgerStore(store, profileId, ids, { compareWithFullLedger: true });
        return {
          profileId,
          profiles: new ProfileRepository(store, ctx),
          wallets: new WalletRepository(store, ledger, ctx),
          transactions: new TransactionRepository(store, ledger, ctx),
          movements: new MovementRepository(store, ledger, ctx),
          refunds: new RefundRepository(store, ledger, ctx),
          people: new PersonRepository(store, ctx),
          debts: new DebtRepository(store, ledger, ctx),
          links: new RecordLinkRepository(store, ctx),
          attachments: new AttachmentRepository(store, ctx),
          goals: new GoalRepository(store, ctx),
          receipts: new ReceiptRepository(store, ctx),
          merchants: new MerchantRepository(store, ctx),
          assets: new AssetRepository(store, ledger, ctx),
          holdings: new HoldingRepository(store, ledger, ctx),
          products: new ProductRepository(store, ctx),
          memberBudgets: new MemberBudgetRepository(store, ctx),
          cards: new PaymentCardRepository(store, ctx),
          walletDetails: new WalletDetailsRepository(store, ctx),
          household: new HouseholdRepository(store, ctx),
          tags: new TagRepository(store, ctx),
          events: new EventRepository(store, ctx),
          dashboardPreferences: new DashboardPreferencesRepository(store, ctx),
          profileSettings: new ProfileSettingsRepository(store, ctx),
          debtSchedules: new DebtScheduleRepository(store, ctx),
          photoFiles: files,
          templates: new TemplateRepository(store, ctx),
          rates: new ExchangeRateRepository(store, ctx),
          recurring: new RecurringRepository(store, ledger, ctx),
          settings: new SettingsRepository(store),
          cloud: new CloudStateRepository(store, ids),
          // The engine is tested in packages/sync; the controller with its own fake.
          sync: {
            status: () =>
              Promise.resolve({ paused: null, lastSyncedAt: null, waiting: 0, needsReview: 0 }),
            run: () => Promise.resolve({ status: 'notLinked' as const }),
            conflicts: () => Promise.resolve([]),
            dismiss: () => Promise.resolve(),
            read: () => Promise.resolve(null),
            writeRecord: () => Promise.resolve(),
          },
          budgets: new BudgetRepository(store, ctx),
          categories: new CategoryRepository(store, ctx),
          snapshot: () => store.snapshot(),
          replaceAll: (snapshot) => store.replaceAll(snapshot as never),
          close: () => Promise.resolve(),
        };
      },
    },
    ids,
    clock,
    events,
    deviceTimeZone: () => timeZone,
  };
  const { deviceId } = await startApp(deps);
  const active: OpenProfile = await createLocalProfile(deps, deviceId, {
    name: '',
    locale: 'en',
    baseCurrency,
  });
  emitted.length = 0;
  const store = stores.get(active.profile.id) as LocalStore;
  return { deps, active, emitted, store, ids, clock, photoFiles, stores };
}
