'use client';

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
import { requestPersistentStorage } from '@expense-planner/data-access/indexeddb';
import type { Language } from '@expense-planner/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { LanguageProvider } from '../language/LanguageProvider.tsx';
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
  const [queryClient] = useState(newQueryClient);
  const [deps] = useState<AppDeps>(() =>
    createWebServices(() => setApp({ status: 'closedByBrowser' })),
  );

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
        setLanguageState(started.language ?? 'en');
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

  const value = useMemo<AppContextValue>(
    () => ({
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
