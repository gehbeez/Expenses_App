import { SyncController, type SyncView } from '@expense-planner/application';
import { backoffDelay } from '@expense-planner/sync';
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';

/** Exported for screen tests, which give a controller that never starts. */
export const SyncContext = createContext<SyncController | null>(null);

/**
 * Runs sync for the open profile (EP-021, D8): on open, when the app returns to the foreground,
 * after commits, every 5 minutes and on Sync now. Nothing runs without a link and a stored
 * session. One app instance, so no lock.
 */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { deps, active } = useServices();
  const controller = useMemo(
    () =>
      new SyncController(deps, active, {
        setTimer: (run, ms) => setTimeout(run, ms),
        clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        now: () => performance.now(),
        backoff: backoffDelay,
      }),
    [deps, active],
  );
  useEffect(() => {
    controller.start();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') controller.trigger('foreground');
    });
    return () => {
      subscription.remove();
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
