'use client';

import { SyncController, type SyncView } from '@expense-planner/application';
import { backoffDelay } from '@expense-planner/sync';
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';

/** One tab syncs at a time (D8, Web Locks); a tab that finds the lock taken skips the run. */
async function exclusive(name: string, work: () => Promise<void>): Promise<boolean> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) {
    await work();
    return true;
  }
  return locks.request(name, { ifAvailable: true }, async (lock) => {
    if (lock === null) return false;
    await work();
    return true;
  });
}

/** Exported for screen tests, which give a controller that never starts. */
export const SyncContext = createContext<SyncController | null>(null);

/**
 * Runs sync for the open profile (EP-021, D8): on open, when the tab becomes visible again, after
 * commits, every 5 minutes and on Sync now. Nothing runs without a link and a stored session.
 */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { deps, active } = useServices();
  const controller = useMemo(
    () =>
      new SyncController(deps, active, {
        setTimer: (run, ms) => window.setTimeout(run, ms),
        clearTimer: (handle) => window.clearTimeout(handle as number),
        now: () => performance.now(),
        backoff: backoffDelay,
        exclusive,
      }),
    [deps, active],
  );
  useEffect(() => {
    controller.start();
    const onVisible = () => {
      if (document.visibilityState === 'visible') controller.trigger('foreground');
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      controller.stop();
    };
  }, [controller]);
  return <SyncContext value={controller}>{children}</SyncContext>;
}

export function useSyncController(): SyncController {
  const controller = useContext(SyncContext);
  if (!controller) throw new Error('useSyncController outside SyncProvider');
  return controller;
}

export function useSyncView(): SyncView {
  const controller = useSyncController();
  return useSyncExternalStore(controller.subscribe, controller.getView, controller.getView);
}
