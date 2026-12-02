import {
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
import { DEFAULT_LANGUAGE, translate, type Language } from '@expense-planner/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Alert, Appearance } from 'react-native';
import {
  ensureDirection,
  nativeDirectionHost,
  switchLanguage,
  type DirectionHost,
} from '../language/direction.ts';
import { LanguageProvider } from '../language/LanguageProvider.tsx';

export type AppStatus =
  | { status: 'loading' }
  | { status: 'error' }
  /** The database is newer than this app (ADR-018). */
  | { status: 'upgradeRequired' }
  /** No profile yet, or onboarding not finished; `active` is set once the profile exists. */
  | { status: 'onboarding'; deviceId: Uuid; active: OpenProfile | null }
  | { status: 'ready'; deviceId: Uuid; active: OpenProfile };

export interface AppContextValue {
  app: AppStatus;
  deps: AppDeps;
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

/** A manual choice overrides the device for every useColorScheme (ADR-012, EP-024). */
function applyTheme(theme: ThemeChoice): void {
  Appearance.setColorScheme(theme === 'system' ? 'unspecified' : theme);
}

export const AppContext = createContext<AppContextValue | null>(null);

/** ADR-015: local reads never wait for the network, and are not retried. */
function newQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { networkMode: 'always', retry: false, staleTime: Infinity },
      mutations: { networkMode: 'always', retry: false },
    },
  });
}

/** Asks before the restart a direction change needs (ADR-013), in the current language. */
function confirmRestart(language: Language): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      translate(language, 'language.title'),
      translate(language, 'language.reloadNotice'),
      [
        {
          text: translate(language, 'common.cancel'),
          style: 'cancel',
          onPress: () => resolve(false),
        },
        { text: translate(language, 'language.restart'), onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function AppProvider({
  deps,
  host = nativeDirectionHost,
  children,
}: {
  deps: AppDeps;
  host?: DirectionHost;
  children: React.ReactNode;
}) {
  const [app, setApp] = useState<AppStatus>({ status: 'loading' });
  const [language, setLanguageState] = useState<Language>(DEFAULT_LANGUAGE);
  const [theme, setThemeState] = useState<ThemeChoice>('system');
  const [queryClient] = useState(newQueryClient);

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
          if (entity === 'tags' || entity === 'events') {
            void queryClient.invalidateQueries({ queryKey: ['transactions'] });
            void queryClient.invalidateQueries({ queryKey: ['categories', 'filter-options'] });
          }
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
      if (!live) return;
      const saved = registry.theme ?? 'system';
      setThemeState(saved);
      if (saved !== 'system') applyTheme(saved);
    });
    startApp(deps).then(
      (started) => {
        if (!live) return;
        const shown = started.language ?? DEFAULT_LANGUAGE;
        // A restart is on its way when the direction must change; stay on the splash.
        if (ensureDirection(shown, host)) return;
        setLanguageState(shown);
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
        setLanguageState(saved ?? DEFAULT_LANGUAGE);
        setApp({ status: 'upgradeRequired' });
      },
    );
    return () => {
      live = false;
    };
  }, [deps, host]);

  const active = app.status === 'ready' || app.status === 'onboarding' ? app.active : null;

  const setLanguage = useCallback(
    (next: Language) => {
      void switchLanguage({
        current: language,
        next,
        host,
        confirmRestart: () => confirmRestart(language),
        save: async (chosen) => {
          const profile = await changeLanguage(deps, active, chosen);
          if (profile && active) {
            setApp((current) =>
              current.status === 'ready' || current.status === 'onboarding'
                ? { ...current, active: { ...active, profile } }
                : current,
            );
          }
        },
      }).then((result) => {
        if (result === 'applied') setLanguageState(next);
      });
    },
    [deps, host, language, active],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      app,
      deps,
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
      async resetApp() {
        await resetData(deps, active);
        queryClient.clear();
        applyTheme('system');
        setThemeState('system');
        const started = await startApp(deps);
        // Back to the default language: an Arabic layout restarts into LTR first (ADR-013).
        if (ensureDirection(DEFAULT_LANGUAGE, host)) return;
        setLanguageState(DEFAULT_LANGUAGE);
        setApp({ status: 'onboarding', deviceId: started.deviceId, active: null });
      },
      async restoreApp(backup) {
        const restored = await restoreBackup(deps, active, backup);
        queryClient.clear();
        // The registry already names the restored profile: a direction change restarts into it.
        if (ensureDirection(restored.profile.locale, host)) return;
        const { deviceId } = await deps.registry.load();
        setLanguageState(restored.profile.locale);
        setApp({ status: 'ready', deviceId: deviceId ?? '', active: restored });
      },
      async adoptedApp(adopted) {
        queryClient.clear();
        // The registry already names the adopted profile: a direction change restarts into it.
        if (ensureDirection(adopted.profile.locale, host)) return;
        const { deviceId } = await deps.registry.load();
        setLanguageState(adopted.profile.locale);
        setApp({ status: 'ready', deviceId: deviceId ?? '', active: adopted });
      },
    }),
    [app, active, deps, theme, queryClient, host],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AppContext value={value}>
        <LanguageProvider language={language} setLanguage={setLanguage}>
          {children}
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
