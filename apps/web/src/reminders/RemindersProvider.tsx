'use client';

import { reminderNotices, remindersOn, setRemindersOn } from '@expense-planner/application';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import {
  askPermission,
  permissionState,
  showDueReminders,
  type PermissionState,
} from './notifications.ts';

/** How often an open tab looks for reminders that have come due. */
export const REMINDER_CHECK_MS = 60 * 1000;

interface RemindersValue {
  on: boolean;
  permission: PermissionState;
  setOn: (on: boolean) => Promise<void>;
  /** Asks for permission when it has not been asked yet; called when a reminder is turned on. */
  allow: () => Promise<void>;
}

const RemindersContext = createContext<RemindersValue>({
  on: true,
  permission: 'unsupported',
  setOn: () => Promise.resolve(),
  allow: () => Promise.resolve(),
});

export const useReminders = () => useContext(RemindersContext);

/**
 * EP-033 (ADR-043): while a tab is open, shows each reminder whose time has come. It looks on
 * open, on return to the tab, after any change that can move a reminder, and every minute.
 */
export function RemindersProvider({ children }: { children: React.ReactNode }) {
  const { deps, active } = useServices();
  const { language } = useLanguage();
  const router = useRouter();
  const [on, setOnState] = useState(true);
  const [permission, setPermission] = useState<PermissionState>('unsupported');
  const running = useRef(false);

  const check = useCallback(() => {
    setPermission(permissionState());
    if (running.current) return;
    running.current = true;
    reminderNotices(deps, active)
      .then((notices) =>
        showDueReminders(notices, deps.clock.now(), language, (url) => router.push(url)),
      )
      .catch(() => undefined)
      .finally(() => {
        running.current = false;
      });
  }, [deps, active, language, router]);

  useEffect(() => {
    void remindersOn(deps).then(setOnState);
    check();
    const timer = window.setInterval(check, REMINDER_CHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribe = deps.events.subscribe((entities) => {
      if (
        entities.some(
          (e) =>
            e === 'recurring' ||
            e === 'debts' ||
            e === 'people' ||
            e === 'wallets' ||
            e === 'transactions',
        )
      )
        check();
    });
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [deps, check]);

  const value = useMemo<RemindersValue>(
    () => ({
      on,
      permission,
      setOn: async (next) => {
        await setRemindersOn(deps, next);
        setOnState(next);
        if (next) setPermission(await askPermission());
        check();
      },
      allow: async () => {
        setPermission(await askPermission());
        check();
      },
    }),
    [on, permission, deps, check],
  );
  return <RemindersContext value={value}>{children}</RemindersContext>;
}
