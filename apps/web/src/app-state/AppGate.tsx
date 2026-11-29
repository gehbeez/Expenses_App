'use client';

import { AppShell } from '../components/AppShell.tsx';
import { CatchUpProvider } from '../recurring/CatchUp.tsx';
import { RemindersProvider } from '../reminders/RemindersProvider.tsx';
import { SyncProvider } from '../sync/SyncProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { LockGate } from '../lock/AppLock.tsx';
import { Onboarding } from '../onboarding/Onboarding.tsx';
import { useApp } from './AppProvider.tsx';

/** Shows onboarding until a profile exists (S01), then the app shell. */
export function AppGate({ children }: { children: React.ReactNode }) {
  const { app } = useApp();
  const { t } = useLanguage();
  switch (app.status) {
    case 'loading':
      return (
        <p className="startup" role="status">
          {t('startup.loading')}
        </p>
      );
    case 'error':
      return (
        <div className="startup">
          <p role="alert">{t('error.generic')}</p>
          {/* The local database could not open; Retry starts the app again (EP-071). */}
          <button type="button" className="button-primary" onClick={() => window.location.reload()}>
            {t('common.retry')}
          </button>
        </div>
      );
    case 'upgradeRequired':
      return (
        <div className="startup" role="alert">
          <p>{t('startup.updateRequired')}</p>
          <button type="button" className="button-primary" onClick={() => window.location.reload()}>
            {t('startup.reloadAction')}
          </button>
        </div>
      );
    case 'closedByBrowser':
      return (
        <div className="startup" role="alert">
          <p>{t('startup.reload')}</p>
          <button type="button" className="button-primary" onClick={() => window.location.reload()}>
            {t('startup.reloadAction')}
          </button>
        </div>
      );
    case 'onboarding':
      return <Onboarding />;
    case 'ready':
      return (
        <CatchUpProvider>
          <SyncProvider>
            {/* EP-033: reminders name no amount, so they show while the lock is on too. */}
            <RemindersProvider>
              {/* EP-029: sync keeps running while the lock covers the app. */}
              <LockGate>
                <AppShell>{children}</AppShell>
              </LockGate>
            </RemindersProvider>
          </SyncProvider>
        </CatchUpProvider>
      );
  }
}
