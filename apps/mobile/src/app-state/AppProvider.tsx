import {
  dashboardRefreshesOn,
  changeLanguage,
  createFirstWallet,
  createLocalProfile,
  isUpgradeRequired,
  startApp,
  type AppDeps,
  type ChangedEntity,
  type FirstWalletForm,
  type OpenProfile,
  type ProfileForm,
} from '@expense-planner/application';
import type { Uuid, Wallet } from '@expense-planner/contracts';
import { DEFAULT_LANGUAGE, translate, type Language } from '@expense-planner/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Alert } from 'react-native';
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
  const [queryClient] = useState(newQueryClient);

  useEffect(
    () =>
      deps.events.subscribe((entities: readonly ChangedEntity[]) => {
        for (const entity of entities) {
          void queryClient.invalidateQueries({ queryKey: [entity] });
          // Balances are derived from the ledger, so wallet views refresh with it.
          if (entity === 'ledger') void queryClient.invalidateQueries({ queryKey: ['wallets'] });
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
    startApp(deps).then(
      (started) => {
        if (!live) return;
        const shown = started.language ?? DEFAULT_LANGUAGE;
        // A restart is on its way when the direction must change; stay on the splash.
        if (ensureDirection(shown, host)) return;
        setLanguageState(shown);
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
    }),
    [app, active, deps],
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
