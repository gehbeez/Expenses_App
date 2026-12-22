'use client';

import {
  FAMILY_ENTITIES,
  MERCHANT_ENTITIES,
  ASSET_ENTITIES,
  HOLDING_ENTITIES,
  dashboardRefreshesOn,
  changeLanguage,
  changeTheme,
  createFirstWallet,
  createLocalProfile,
  isUpgradeRequired,
  resetData,
  restoreBackup,
  type OpenedBackup,
  startApp,
  type AppDeps,
  type ChangedEntity,
  type FirstWalletForm,
  type OpenProfile,
  type ProfileForm,
  checkPhotoFiles,
} from '@expense-planner/application';
import type { Profile, ThemeChoice, Uuid, Wallet } from '@expense-planner/contracts';
import { requestPersistentStorage } from '@expense-planner/data-access/indexeddb';
import type { Language } from '@expense-planner/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { LanguageProvider } from '../language/LanguageProvider.tsx';
import { ReplacingCover, type Replacing } from './ReplacingCover.tsx';
import { startPwa } from '../pwa/pwa.ts';
import { createWebServices } from '../services/webServices.ts';

export type AppStatus =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'closedByBrowser' }
  /** The database is newer than this app (ADR-018). */
  | { status: 'upgradeRequired' }
  /** No profile yet, or onboarding not finished; `active` is set once the profile exists. */
  | { status: 'onboarding'; deviceId: Uuid; active: OpenProfile | null }
  | { status: 'ready'; deviceId: Uuid; active: OpenProfile };

export type PersistenceResult = 'granted' | 'notGranted';

interface AppContextValue {
  app: AppStatus;
  deps: AppDeps;
  /** Web only: asks the browser to keep this site's data (EP-005 storage health). */
  requestPersistence: () => Promise<PersistenceResult>;
  createProfile: (form: ProfileForm) => Promise<OpenProfile>;
  createWallet: (form: FirstWalletForm) => Promise<Wallet>;
  finishOnboarding: () => void;
  /** This device's theme choice (EP-024); 'system' follows the device. */
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  /** Keeps the open profile current after a change such as the base currency (EP-024). */
  profileChanged: (profile: Profile) => void;
  /** Reset data (EP-024): erases everything on this device and starts again at S01. */
  resetApp: () => Promise<void>;
  /** Restores a backup (EP-028), replacing everything on this device, and opens it. */
  restoreApp: (backup: OpenedBackup) => Promise<void>;
  /** Opens a profile adopted from the cloud account (EP-020, cases C and D). */
  adoptedApp: (adopted: OpenProfile) => Promise<void>;
}

/** The manual choice sits on <html> as data-theme; the device setting needs none (ADR-012). */
function applyTheme(theme: ThemeChoice): void {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset['theme'];
  else root.dataset['theme'] = theme;
}

const AppContext = createContext<AppContextValue | null>(null);

/** ADR-015: local reads never wait for the network, and are not retried. */
function newQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { networkMode: 'always', retry: false, staleTime: Infinity },
      mutations: { networkMode: 'always', retry: false },
    },
  });
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [app, setApp] = useState<AppStatus>({ status: 'loading' });
  const [language, setLanguageState] = useState<Language | null>(null);
  const [theme, setThemeState] = useState<ThemeChoice>('system');
  // EP-108: reset, restore and adopt replace this device's data and reopen its database. Each
  // starts a new cache and remounts the screens, in the same update that hands them the new
  // database, so a read begun through the closed one can never land in what they show.
  const [generation, setGeneration] = useState(0);
  const queryClient = useMemo(newQueryClient, [generation]);
  // EP-108: while the data is replaced, a cover takes every tap and key, so none can land on a
  // screen that is about to be replaced. It lifts after the new screens are committed.
  const [replacing, setReplacing] = useState<Replacing | null>(null);
  useEffect(() => setReplacing(null), [generation]);
  const [deps] = useState<AppDeps>(() =>
    createWebServices(() => setApp({ status: 'closedByBrowser' })),
  );

  // EP-031: the service worker and install prompt, from the first screen on.
  useEffect(startPwa, []);

  useEffect(
    () =>
      deps.events.subscribe((entities: readonly ChangedEntity[]) => {
        // Settings, rates and the profile (base currency) change what many screens show, and
        // change rarely (EP-024, EP-030): every screen refreshes.
        if (entities.some((e) => e === 'settings' || e === 'rates' || e === 'profile')) {
          void queryClient.invalidateQueries();
          return;
        }
        for (const entity of entities) {
          void queryClient.invalidateQueries({ queryKey: [entity] });
          // Balances are derived from the ledger, so wallet views refresh with it.
          if (entity === 'ledger') void queryClient.invalidateQueries({ queryKey: ['wallets'] });
          // EP-039: tag and event names show on S03 rows, chips and filter lists.
          // EP-040, EP-041: card and person names show on S03 rows, S05 and S07.
          if (entity === 'cards') void queryClient.invalidateQueries({ queryKey: ['wallets'] });
          if (
            entity === 'tags' ||
            entity === 'events' ||
            entity === 'cards' ||
            entity === 'people' ||
            entity === 'merchants'
          ) {
            void queryClient.invalidateQueries({ queryKey: ['transactions'] });
            void queryClient.invalidateQueries({ queryKey: ['categories', 'filter-options'] });
          }
        }
        // EP-040, EP-058: member budgets, a person's spending and S22.
        if (entities.some((e) => FAMILY_ENTITIES.includes(e))) {
          void queryClient.invalidateQueries({ queryKey: ['family'] });
        }
        // EP-045: S31 and S32 figures come from transactions and receipts.
        if (entities.some((e) => MERCHANT_ENTITIES.includes(e))) {
          void queryClient.invalidateQueries({ queryKey: ['merchants'] });
          void queryClient.invalidateQueries({ queryKey: ['products'] });
        }
        // EP-042: S33 reads assets, their movements and the wallets they use.
        if (entities.some((e) => ASSET_ENTITIES.includes(e))) {
          void queryClient.invalidateQueries({ queryKey: ['assets'] });
        }
        // EP-043: S34, the holding screens and S07's investment section.
        if (entities.some((e) => HOLDING_ENTITIES.includes(e))) {
          void queryClient.invalidateQueries({ queryKey: ['investments'] });
        }
        // The dashboard refreshes only when what its widgets read changed (EP-050).
        if (dashboardRefreshesOn('main', entities)) {
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        }
      }),
    [deps, queryClient],
  );

  useEffect(() => {
    let live = true;
    void deps.registry.load().then((registry) => {
      if (live) setThemeState(registry.theme ?? 'system');
    });
    startApp(deps).then(
      (started) => {
        if (!live) return;
        setLanguageState(started.language ?? 'en');
        // EP-094: files left without a row by a crash or a failed delete are removed; never blocks.
        if (started.active) void checkPhotoFiles(started.active).catch(() => undefined);
        setApp(
          started.active
            ? { status: 'ready', deviceId: started.deviceId, active: started.active }
            : { status: 'onboarding', deviceId: started.deviceId, active: null },
        );
      },
      async (error: unknown) => {
        if (!isUpgradeRequired(error)) {
          if (live) setApp({ status: 'error' });
          return;
        }
        // No profile could be opened, so the message uses the device's saved language.
        const { language: saved } = await deps.registry.load();
        if (!live) return;
        setLanguageState(saved ?? 'en');
        setApp({ status: 'upgradeRequired' });
      },
    );
    return () => {
      live = false;
    };
  }, [deps]);

  const active = app.status === 'ready' || app.status === 'onboarding' ? app.active : null;

  const setLanguage = useCallback(
    (next: Language) => {
      void changeLanguage(deps, active, next).then((profile) => {
        setLanguageState(next);
        if (profile && active) {
          const updated = { ...active, profile };
          setApp((current) =>
            current.status === 'ready' || current.status === 'onboarding'
              ? { ...current, active: updated }
              : current,
          );
        }
      });
    },
    [deps, active],
  );

  const value = useMemo<AppContextValue>(() => {
    /** Runs a replacement under the cover; success lifts it with the new screens. */
    const underCover = async (kind: Replacing, work: () => Promise<void>): Promise<void> => {
      setReplacing(kind);
      try {
        await work();
      } catch (error) {
        setReplacing(null);
        throw error;
      }
    };
    return {
      app,
      deps,
      async requestPersistence() {
        const health = await requestPersistentStorage();
        return health.persisted ? 'granted' : 'notGranted';
      },
      async createProfile(form) {
        if (app.status !== 'onboarding') throw new Error('not onboarding');
        const created = await createLocalProfile(deps, app.deviceId, form);
        setApp({ ...app, active: created });
        return created;
      },
      createWallet(form) {
        if (!active) return Promise.reject(new Error('no profile'));
        return createFirstWallet(deps, active, form);
      },
      finishOnboarding() {
        setApp((current) =>
          current.status === 'onboarding' && current.active
            ? { status: 'ready', deviceId: current.deviceId, active: current.active }
            : current,
        );
      },
      theme,
      setTheme(next) {
        void changeTheme(deps, next).then(() => {
          setThemeState(next);
          applyTheme(next);
        });
      },
      profileChanged(profile) {
        setApp((current) =>
          (current.status === 'ready' || current.status === 'onboarding') && current.active
            ? { ...current, active: { ...current.active, profile } }
            : current,
        );
      },
      resetApp: () =>
        underCover('reset', async () => {
          await resetData(deps, active);
          queryClient.clear();
          applyTheme('system');
          setThemeState('system');
          const started = await startApp(deps);
          setLanguageState(started.language ?? 'en');
          setGeneration((n) => n + 1);
          setApp({ status: 'onboarding', deviceId: started.deviceId, active: null });
        }),
      restoreApp: (backup) =>
        underCover('restore', async () => {
          const restored = await restoreBackup(deps, active, backup);
          queryClient.clear();
          const { deviceId } = await deps.registry.load();
          setLanguageState(restored.profile.locale);
          setGeneration((n) => n + 1);
          setApp({ status: 'ready', deviceId: deviceId ?? '', active: restored });
        }),
      adoptedApp: (adopted) =>
        underCover('adopt', async () => {
          queryClient.clear();
          const { deviceId } = await deps.registry.load();
          setLanguageState(adopted.profile.locale);
          setGeneration((n) => n + 1);
          setApp({ status: 'ready', deviceId: deviceId ?? '', active: adopted });
        }),
    };
  }, [app, active, deps, theme, queryClient]);

  return (
    <QueryClientProvider key={generation} client={queryClient}>
      <AppContext value={value}>
        <LanguageProvider language={language} setLanguage={setLanguage}>
          {/* display: contents, so the layout is unchanged; inert keeps keys and taps out. */}
          <div className="app-content" inert={replacing !== null} aria-busy={replacing !== null}>
            {children}
          </div>
          <ReplacingCover replacing={replacing} />
        </LanguageProvider>
      </AppContext>
    </QueryClientProvider>
  );
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}

/** The open profile; only for screens shown once the app is ready. */
export function useActiveProfile(): OpenProfile {
  const { app } = useApp();
  if (app.status !== 'ready') throw new Error('no active profile');
  return app.active;
}

/** Use-case dependencies and the open profile, for screens of the ready app (ADR-014). */
export function useServices(): { deps: AppDeps; active: OpenProfile } {
  const { app, deps } = useApp();
  if (app.status !== 'ready') throw new Error('no active profile');
  return { deps, active: app.active };
}
