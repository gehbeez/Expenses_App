import {
  ChangeEvents,
  type AppDeps,
  type NewProfileInput,
  type NewWalletInput,
  type ProfileOpener,
  type ProfileSession,
  type RegistryState,
} from '@expense-planner/application';
import type { Profile, Uuid, Wallet } from '@expense-planner/contracts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const NOW = '2026-11-03T21:30:00.000Z';

const unused = () => Promise.reject(new Error('not used by these tests'));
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

/** In-memory ports for the real use cases: one "database" per profile, kept across opens. */
export function fakeDeps(initial: Partial<RegistryState> = {}) {
  let state: RegistryState = {
    deviceId: null,
    activeProfileId: null,
    pendingProfileId: null,
    language: null,
    theme: null,
    appLock: null,
    reminders: null,
    ...initial,
  };
  const databases = new Map<Uuid, { profile: Profile | null; wallets: NewWalletInput[] }>();
  const opener: ProfileOpener = {
    open(profileId, deviceId) {
      const db = databases.get(profileId) ?? { profile: null, wallets: [] };
      databases.set(profileId, db);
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
        rates: { list: () => Promise.resolve([]) } as unknown as ProfileSession['rates'],
        recurring: {} as ProfileSession['recurring'],
        profiles: {
          get: () => Promise.resolve(db.profile),
          createWithDefaults: (input: NewProfileInput) => {
            db.profile ??= {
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
            return Promise.resolve({ profile: db.profile, created: true });
          },
          update: (changes: Partial<NewProfileInput>, expectedVersion: number) => {
            if (!db.profile) return Promise.reject(new Error('NOT_FOUND'));
            db.profile = { ...db.profile, ...changes, version: expectedVersion + 1 };
            return Promise.resolve(db.profile);
          },
        },
        wallets: {
          ...notUsedHere,
          list: () =>
            Promise.resolve(
              db.wallets.map((w, i): Wallet => ({
                id: uuid(0x900 + i),
                ownerId: profileId,
                createdAt: NOW,
                updatedAt: NOW,
                schemaVersion: 2,
                version: 0,
                deletedAt: null,
                deviceId,
                name: w.name,
                currency: w.currency,
                type: w.type,
                icon: w.icon,
                sortOrder: i,
                archivedAt: null,
              })),
            ),
          create: async (input: NewWalletInput) => {
            db.wallets.push(input);
            const [wallet] = (
              await opener.open(profileId, deviceId).then((s) => s.wallets.list())
            ).slice(-1);
            return wallet as Wallet;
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
          revisions: unused,
          void: unused,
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
        cloud: { link: unused, setLink: unused, sessionItems: unused, setSessionItem: unused },
        sync: {
          status: unused,
          run: unused,
          conflicts: () => Promise.resolve([]),
          dismiss: unused,
          read: unused,
          writeRecord: unused,
        },
        budgets: {
          list: unused,
          get: unused,
          create: unused,
          update: unused,
          archive: unused,
          unarchive: unused,
        },
        snapshot: () => Promise.reject(new Error('not in the fake')),
        replaceAll: () => Promise.reject(new Error('not in the fake')),
        close: () => Promise.resolve(),
      });
    },
    erase(profileId) {
      databases.delete(profileId);
      return Promise.resolve();
    },
  };
  let next = 1;
  const deps: AppDeps = {
    registry: {
      load: () => Promise.resolve({ ...state }),
      update: (patch) => {
        state = { ...state, ...patch };
        return Promise.resolve();
      },
    },
    opener,
    ids: { newId: () => uuid(next++) },
    clock: { now: () => NOW },
    events: new ChangeEvents(),
    deviceTimeZone: () => 'Asia/Riyadh',
  };
  return { deps, databases, registry: () => state };
}
