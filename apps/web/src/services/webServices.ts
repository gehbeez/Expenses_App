// Composition root for the web app (ADR-014): the only place that builds stores and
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
  webCryptoRandom,
} from '@expense-planner/data-access';
import { syncSession } from '@expense-planner/sync';
import {
  deleteDexieStore,
  deleteDexiePhotoFiles,
  openDexiePhotoFiles,
  indexedDbName,
  openDexieStore,
} from '@expense-planner/data-access/indexeddb';

/** localStorage keys of the device registry. It never holds financial data. */
export const REGISTRY_KEYS = {
  deviceId: 'ep.deviceId',
  activeProfileId: 'ep.activeProfileId',
  pendingProfileId: 'ep.pendingProfileId',
  language: 'ep.language',
  theme: 'ep.theme',
  appLock: 'ep.appLock',
  reminders: 'ep.reminders',
} as const satisfies Record<keyof RegistryState, string>;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice applies to this page only.
  }
}

const parsed = <T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  v: unknown,
) => {
  const result = schema.safeParse(v);
  return result.success ? (result.data as T) : null;
};

/** Registry values are strings, except the app lock (EP-029), kept as JSON. */
function encode(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function json(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export const webRegistry: AppRegistry = {
  load() {
    return Promise.resolve({
      deviceId: parsed(UuidSchema, read(REGISTRY_KEYS.deviceId)),
      activeProfileId: parsed(UuidSchema, read(REGISTRY_KEYS.activeProfileId)),
      pendingProfileId: parsed(UuidSchema, read(REGISTRY_KEYS.pendingProfileId)),
      language: parsed(LocaleSchema, read(REGISTRY_KEYS.language)),
      theme: parsed(ThemeChoiceSchema, read(REGISTRY_KEYS.theme)),
      appLock: parsed(AppLockSchema, json(read(REGISTRY_KEYS.appLock))),
      reminders: parsed(RemindersSwitchSchema, read(REGISTRY_KEYS.reminders)),
    });
  },
  update(patch) {
    for (const [key, value] of Object.entries(patch) as [keyof RegistryState, unknown][]) {
      write(REGISTRY_KEYS[key], encode(value));
    }
    return Promise.resolve();
  },
};

/**
 * Runs before first paint (ADR-013) so a saved Arabic choice opens right-to-left without a
 * flash of the LTR layout. Kept tiny and dependency-free because it is inlined in <head>.
 */
export const PRELOAD_DIRECTION_SCRIPT = `try{var h=document.documentElement;if(localStorage.getItem(${JSON.stringify(
  REGISTRY_KEYS.language,
)})==='ar'){h.lang='ar';h.dir='rtl';}var m=localStorage.getItem(${JSON.stringify(
  REGISTRY_KEYS.theme,
)});if(m==='light'||m==='dark')h.dataset.theme=m;}catch(e){}`;

// EP-020: the cloud project, inlined at build time (dot access only: Next.js replaces it).
// Without both values the app has no sign-in.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

/**
 * The cloud adapter, loaded on first sign-in only (E6): its module is a separate chunk, and
 * no client exists before the user asks to sign in, so local use makes no request.
 */
function cloudFactory(): Pick<AppDeps, 'cloud'> {
  if (SUPABASE_URL === '' || SUPABASE_ANON_KEY === '') return {};
  return {
    cloud: async (storage) => {
      const { SupabaseCloudAccount } = await import('@expense-planner/data-access/supabase');
      return new SupabaseCloudAccount({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, storage });
    },
  };
}

export function createWebServices(onClosedByBrowser: () => void): AppDeps {
  const ids = uuidV7Generator(webCryptoRandom());
  const now = (): UtcTimestamp => new Date().toISOString();
  const opener: ProfileOpener = {
    async open(profileId, deviceId) {
      // EP-021: on a linked profile every commit also queues its change for sync.
      const store = recordingStore(
        await openDexieStore(indexedDbName(profileId), { onClosedByBrowser }),
        ids,
      );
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
        photoFiles: openDexiePhotoFiles(indexedDbName(profileId)),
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
      await deleteDexieStore(indexedDbName(profileId));
      // EP-094: its photo database.
      await deleteDexiePhotoFiles(indexedDbName(profileId));
    },
  };
  return {
    registry: webRegistry,
    opener,
    ids,
    clock: { now },
    events: new ChangeEvents(),
    deviceTimeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...cloudFactory(),
  };
}
