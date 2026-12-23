// Composition root for the mobile app (ADR-014): the only place that builds stores and
// repositories. Screens use the app state and use cases, never these directly.
import {
  ChangeEvents,
  type AppDeps,
  type AppRegistry,
  type ProfileOpener,
  type RegistryState,
} from '@expense-planner/application';
import {
  LocaleSchema,
  ThemeChoiceSchema,
  AppLockSchema,
  RemindersSwitchSchema,
  UuidSchema,
  type UtcTimestamp,
  type Uuid,
} from '@expense-planner/contracts';
import {
  CategoryRepository,
  LedgerStore,
  ProfileRepository,
  BudgetRepository,
  SettingsRepository,
  CloudStateRepository,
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
  TransactionRepository,
  WalletRepository,
  recordingStore,
  uuidV7Generator,
} from '@expense-planner/data-access';
import { syncSession } from '@expense-planner/sync';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { openExpoSqliteDriver, sqliteDatabaseName } from '@expense-planner/data-access/sqlite/expo';
import { erasePhotoFiles, nativePhotoFiles } from './photoFiles.ts';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { deleteDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * Device registry in a small app-level database, outside every profile database: it is
 * needed before a profile exists. It holds ids and the startup language, never financial
 * data, so it is not encrypted.
 */
const REGISTRY_DATABASE = 'app-settings.db';
const REGISTRY_KEYS: Record<keyof RegistryState, string> = {
  deviceId: 'deviceId',
  activeProfileId: 'activeProfileId',
  pendingProfileId: 'pendingProfileId',
  language: 'language',
  theme: 'theme',
  appLock: 'appLock',
  reminders: 'reminders',
};

let registryDb: Promise<SQLiteDatabase> | undefined;

function openRegistry(): Promise<SQLiteDatabase> {
  registryDb ??= openDatabaseAsync(REGISTRY_DATABASE).then(async (db) => {
    await db.execAsync(
      'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
    );
    return db;
  });
  return registryDb;
}

const parsed = <T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  v: unknown,
) => {
  const result = schema.safeParse(v);
  return result.success ? (result.data as T) : null;
};

function json(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export const nativeRegistry: AppRegistry = {
  async load() {
    const db = await openRegistry();
    const rows = await db.getAllAsync<{ key: string; value: string }>(
      'SELECT key, value FROM app_settings',
    );
    const get = (key: keyof RegistryState) =>
      rows.find((r) => r.key === REGISTRY_KEYS[key])?.value ?? null;
    return {
      deviceId: parsed(UuidSchema, get('deviceId')),
      activeProfileId: parsed(UuidSchema, get('activeProfileId')),
      pendingProfileId: parsed(UuidSchema, get('pendingProfileId')),
      language: parsed(LocaleSchema, get('language')),
      theme: parsed(ThemeChoiceSchema, get('theme')),
      appLock: parsed(AppLockSchema, json(get('appLock'))),
      reminders: parsed(RemindersSwitchSchema, get('reminders')),
    };
  },
  async update(patch) {
    const db = await openRegistry();
    await db.withTransactionAsync(async () => {
      for (const [key, raw] of Object.entries(patch) as [keyof RegistryState, unknown][]) {
        // Values are strings, except the app lock (EP-029), kept as JSON.
        const value =
          raw === null || raw === undefined
            ? null
            : typeof raw === 'string'
              ? raw
              : JSON.stringify(raw);
        if (value === null) {
          await db.runAsync('DELETE FROM app_settings WHERE key = ?', REGISTRY_KEYS[key]);
        } else {
          await db.runAsync(
            'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
            REGISTRY_KEYS[key],
            value,
          );
        }
      }
    });
  },
};

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * The profile database key: 256 random bits in Android Keystore / iOS Keychain, never
 * backed up or synced (ADR-008, EP-003a). If the key is lost, the database cannot be opened.
 */
async function databaseKey(profileId: Uuid): Promise<string> {
  const name = `ep.dbkey.${profileId}`;
  const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
  const existing = await SecureStore.getItemAsync(name, options);
  if (existing) return existing;
  const key = toHex(getRandomBytes(32));
  await SecureStore.setItemAsync(name, key, options);
  return key;
}

// EP-020: the cloud project, inlined at build time (EXPO_PUBLIC_, dot access only). Without
// both values the app has no sign-in. The emulator reaches the local stack at 10.0.2.2.
const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL as string | undefined) ?? '';
const SUPABASE_ANON_KEY = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string | undefined) ?? '';

/** The cloud adapter, loaded on first sign-in only (E6): no client exists before. */
function cloudFactory(): Pick<AppDeps, 'cloud'> {
  if (SUPABASE_URL === '' || SUPABASE_ANON_KEY === '') return {};
  return {
    cloud: async (storage) => {
      const { SupabaseCloudAccount } = await import('@expense-planner/data-access/supabase');
      return new SupabaseCloudAccount({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, storage });
    },
  };
}

export function createMobileServices(): AppDeps {
  const ids = uuidV7Generator((length) => getRandomBytes(length));
  const now = (): UtcTimestamp => new Date().toISOString();
  const opener: ProfileOpener = {
    async open(profileId, deviceId) {
      const driver = await openExpoSqliteDriver(
        sqliteDatabaseName(profileId),
        await databaseKey(profileId),
      );
      // EP-021: on a linked profile every commit also queues its change for sync.
      const store = recordingStore(await openSqliteStore(driver), ids);
      const ctx = { ownerId: profileId, deviceId, ids, now };
      const ledger = new LedgerStore(store, profileId, ids);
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
        photoFiles: nativePhotoFiles(profileId),
        templates: new TemplateRepository(store, ctx),
        rates: new ExchangeRateRepository(store, ctx),
        recurring: new RecurringRepository(store, ledger, ctx),
        settings: new SettingsRepository(store),
        cloud: new CloudStateRepository(store, ids),
        sync: syncSession(store, { now }),
        budgets: new BudgetRepository(store, ctx),
        categories: new CategoryRepository(store, ctx),
        snapshot: () => store.snapshot(),
        replaceAll: (snapshot) => store.replaceAll(snapshot as never),
        close: () => store.close(),
      };
    },
    async erase(profileId) {
      // Reset data (EP-024): the database file, then its key, which nothing can use any more.
      await deleteDatabaseAsync(sqliteDatabaseName(profileId)).catch((error: unknown) => {
        if (!/not found|no such file|does not exist/i.test(String(error))) throw error;
      });
      await SecureStore.deleteItemAsync(`ep.dbkey.${profileId}`, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      // EP-094: its photo files and their key.
      await erasePhotoFiles(profileId);
    },
  };
  return {
    registry: nativeRegistry,
    opener,
    ids,
    clock: { now },
    events: new ChangeEvents(),
    deviceTimeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...cloudFactory(),
  };
}
