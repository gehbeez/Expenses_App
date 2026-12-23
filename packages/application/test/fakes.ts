import type { Profile, Uuid, Wallet } from '@expense-planner/contracts';
import {
  ChangeEvents,
  type AppDeps,
  type AppRegistry,
  type ChangedEntity,
  type NewProfileInput,
  type NewWalletInput,
  type ProfileOpener,
  type ProfileSession,
  type RegistryState,
} from '../src/index.ts';

export const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
export const NOW = '2026-11-03T21:30:00.000Z';

export class MemoryRegistry implements AppRegistry {
  state: RegistryState = {
    deviceId: null,
    activeProfileId: null,
    pendingProfileId: null,
    language: null,
    theme: null,
    appLock: null,
    reminders: null,
  };
  writes: Partial<RegistryState>[] = [];

  load() {
    return Promise.resolve({ ...this.state });
  }

  update(patch: Partial<RegistryState>) {
    this.writes.push(patch);
    this.state = { ...this.state, ...patch };
    return Promise.resolve();
  }
}

/** One in-memory "database" per profile id, kept across opens like a real file. */
export class MemoryDatabase {
  profile: Profile | null = null;
  wallets: Wallet[] = [];
  walletCreates: { input: NewWalletInput; key: Uuid }[] = [];
}

const unused = () => Promise.reject(new Error('not used by onboarding tests'));

/** Wallet port methods the onboarding tests never call. */
const notUsedHere = {
  get: unused,
  update: unused,
  archive: unused,
  unarchive: unused,
  reorder: unused,
  delete: unused,
  listDeleted: unused,
  restore: unused,
  inUse: unused,
  adjustBalance: unused,
  correctOpening: unused,
  entries: unused,
  dayTotals: unused,
  startInvestment: unused,
  endInvestment: unused,
  setInvestmentOpeningCost: unused,
};

export class MemoryOpener implements ProfileOpener {
  readonly databases = new Map<Uuid, MemoryDatabase>();
  opens: Uuid[] = [];
  failNextOpen = false;

  erased: Uuid[] = [];

  erase(profileId: Uuid): Promise<void> {
    this.erased.push(profileId);
    this.databases.delete(profileId);
    return Promise.resolve();
  }

  open(profileId: Uuid, deviceId: Uuid): Promise<ProfileSession> {
    this.opens.push(profileId);
    if (this.failNextOpen) {
      this.failNextOpen = false;
      return Promise.reject(new Error('disk full'));
    }
    let db = this.databases.get(profileId);
    if (!db) {
      db = new MemoryDatabase();
      this.databases.set(profileId, db);
    }
    const data = db;
    let fakeProfileSettings: unknown = null;
    return Promise.resolve({
      profileId,
      movements: {} as ProfileSession['movements'],
      refunds: { list: () => Promise.resolve([]) } as unknown as ProfileSession['refunds'],
      people: { list: () => Promise.resolve([]) } as unknown as ProfileSession['people'],
      dashboardPreferences: {
        get: () => Promise.resolve(null),
      } as unknown as ProfileSession['dashboardPreferences'],
      profileSettings: {
        get: () => Promise.resolve(fakeProfileSettings),
        change: (change: Record<string, unknown>) => {
          fakeProfileSettings = { ...(fakeProfileSettings ?? {}), ...change };
          return Promise.resolve(fakeProfileSettings);
        },
      } as unknown as ProfileSession['profileSettings'],
      debtSchedules: {
        listAll: () => Promise.resolve({ versions: [], items: [] }),
        listFor: () => Promise.resolve({ versions: [], items: [] }),
      } as unknown as ProfileSession['debtSchedules'],
      goals: {
        list: () => Promise.resolve([]),
        listEntries: () => Promise.resolve([]),
      } as unknown as ProfileSession['goals'],
      receipts: {
        list: () => Promise.resolve([]),
        forSubject: () => Promise.resolve(null),
      } as unknown as ProfileSession['receipts'],
      merchants: {
        list: () => Promise.resolve([]),
        get: () => Promise.resolve(null),
      } as unknown as ProfileSession['merchants'],
      assets: {
        list: () => Promise.resolve([]),
        get: () => Promise.resolve(null),
        listValuations: () => Promise.resolve([]),
        listOwnership: () => Promise.resolve([]),
      } as unknown as ProfileSession['assets'],
      holdings: {
        list: () => Promise.resolve([]),
        get: () => Promise.resolve(null),
        listTrades: () => Promise.resolve([]),
        listPrices: () => Promise.resolve([]),
      } as unknown as ProfileSession['holdings'],
      products: {
        list: () => Promise.resolve([]),
        get: () => Promise.resolve(null),
      } as unknown as ProfileSession['products'],
      memberBudgets: {
        list: () => Promise.resolve([]),
      } as unknown as ProfileSession['memberBudgets'],
      cards: { list: () => Promise.resolve([]) } as unknown as ProfileSession['cards'],
      walletDetails: {
        get: () => Promise.resolve(null),
      } as unknown as ProfileSession['walletDetails'],
      household: {
        get: () => Promise.resolve(null),
        selfPersonId: () => Promise.resolve(null),
      } as unknown as ProfileSession['household'],
      tags: { list: () => Promise.resolve([]) } as unknown as ProfileSession['tags'],
      events: { list: () => Promise.resolve([]) } as unknown as ProfileSession['events'],
      debts: {
        list: () => Promise.resolve([]),
        listSettlements: () => Promise.resolve([]),
      } as unknown as ProfileSession['debts'],
      links: {} as ProfileSession['links'],
      attachments: {
        listAll: () => Promise.resolve([]),
        listFor: () => Promise.resolve([]),
      } as unknown as ProfileSession['attachments'],
      photoFiles: { ids: () => Promise.resolve([]) } as unknown as ProfileSession['photoFiles'],
      cloud: {} as ProfileSession['cloud'],
      sync: {} as ProfileSession['sync'],
      snapshot: () => Promise.reject(new Error('not in the fake')),
      replaceAll: () => Promise.reject(new Error('not in the fake')),
      recurring: {} as ProfileSession['recurring'],
      rates: { list: () => Promise.resolve([]) } as unknown as ProfileSession['rates'],
      profiles: {
        get: () => Promise.resolve(data.profile),
        createWithDefaults: (input: NewProfileInput) => {
          if (data.profile) return Promise.resolve({ profile: data.profile, created: false });
          data.profile = {
            id: profileId,
            ownerId: profileId,
            createdAt: NOW,
            updatedAt: NOW,
            schemaVersion: 2,
            version: 0,
            deletedAt: null,
            deviceId,
            ...input,
          };
          return Promise.resolve({ profile: data.profile, created: true });
        },
        update: (changes: Partial<NewProfileInput>, expectedVersion: number) => {
          if (!data.profile || data.profile.version !== expectedVersion) {
            return Promise.reject(new Error('VERSION_CONFLICT'));
          }
          data.profile = { ...data.profile, ...changes, version: expectedVersion + 1 };
          return Promise.resolve(data.profile);
        },
      },
      wallets: {
        ...notUsedHere,
        list: () => Promise.resolve([...data.wallets]),
        create: (input: NewWalletInput, key: Uuid) => {
          data.walletCreates.push({ input, key });
          const wallet: Wallet = {
            id: uuid(0x900 + data.wallets.length),
            ownerId: profileId,
            createdAt: NOW,
            updatedAt: NOW,
            schemaVersion: 2,
            version: 0,
            deletedAt: null,
            deviceId,
            name: input.name,
            currency: input.currency,
            type: input.type,
            icon: input.icon,
            sortOrder: data.wallets.length,
            archivedAt: null,
          };
          data.wallets.push(wallet);
          return Promise.resolve(wallet);
        },
      },
      transactions: {
        get: unused,
        getTransfer: unused,
        listByOccurred: unused,
        listTransfersByOccurred: unused,
        record: unused,
        revise: unused,
        annotate: unused,
        void: unused,
        revisions: unused,
        recordTransfer: unused,
        reviseTransfer: unused,
        annotateTransfer: unused,
        voidTransfer: unused,
        getGroup: () => Promise.resolve(null),
        recordGroup: unused,
        annotateGroup: unused,
        voidGroup: unused,
      },
      categories: {
        list: unused,
        get: unused,
        create: unused,
        update: unused,
        affectsRecords: unused,
        archive: unused,
        unarchive: unused,
        reorder: unused,
        delete: unused,
      },
      templates: {
        list: unused,
        get: unused,
        create: unused,
        update: unused,
        markUsed: unused,
        setArchived: unused,
        setFavourite: unused,
        delete: unused,
      },
      settings: {
        get: unused,
        set: unused,
        syncMeta: unused,
        exportStatus: unused,
        markExported: unused,
      },
      budgets: {
        list: unused,
        get: unused,
        create: unused,
        update: unused,
        archive: unused,
        unarchive: unused,
      },
      close: () => Promise.resolve(),
    });
  }
}

export function makeDeps(timeZone = 'Asia/Riyadh') {
  const registry = new MemoryRegistry();
  const opener = new MemoryOpener();
  const events = new ChangeEvents();
  const emitted: (readonly ChangedEntity[])[] = [];
  events.subscribe((entities) => emitted.push(entities));
  let next = 1;
  const deps: AppDeps = {
    registry,
    opener,
    events,
    ids: { newId: () => uuid(next++) },
    clock: { now: () => NOW },
    deviceTimeZone: () => timeZone,
  };
  return { deps, registry, opener, emitted };
}
