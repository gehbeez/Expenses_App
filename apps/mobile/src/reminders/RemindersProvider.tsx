import { reminderNotices, remindersOn, setRemindersOn } from '@expense-planner/application';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import {
  askPermission,
  configureNotifications,
  permissionState,
  reminderTarget,
  scheduleReminders,
  type PermissionState,
} from './notifications.ts';

interface RemindersValue {
  on: boolean;
  permission: PermissionState;
  setOn: (on: boolean) => Promise<void>;
  /** Asks for permission when it has not been asked yet; called when a reminder is turned on. */
  allow: () => Promise<void>;
  refreshPermission: () => void;
}

const RemindersContext = createContext<RemindersValue>({
  on: true,
  permission: 'default',
  setOn: () => Promise.resolve(),
  allow: () => Promise.resolve(),
  refreshPermission: () => undefined,
});

export const useReminders = () => useContext(RemindersContext);

/**
 * EP-033 (ADR-043): keeps the device's scheduled reminders equal to the list the data gives. It
 * reschedules on open, on return to the foreground, after any change that can move a reminder
 * (sync pulls publish the same events), and when the switch or the language changes.
 */
export function RemindersProvider({ children }: { children: React.ReactNode }) {
  const { deps, active } = useServices();
  const { language } = useLanguage();
  const [on, setOnState] = useState(true);
  const [permission, setPermission] = useState<PermissionState>('default');
  const running = useRef(false);
  const again = useRef(false);

  const sync = useCallback(() => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    const run = async () => {
      do {
        again.current = false;
        setPermission(await permissionState());
        const notices = await reminderNotices(deps, active);
        await scheduleReminders(notices, deps.clock.now(), language);
      } while (again.current);
    };
    run()
      .catch(() => undefined)
      .finally(() => {
        running.current = false;
      });
  }, [deps, active, language]);

  useEffect(() => {
    configureNotifications();
    void remindersOn(deps).then(setOnState);
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    const unsubscribe = deps.events.subscribe((entities) => {
      // EP-041: a card's due reminder follows its wallet's terms and payments.
      const relevant = ['recurring', 'debts', 'people', 'wallets', 'ledger', 'transactions'];
      if (entities.some((e) => relevant.includes(e))) sync();
    });
    return () => {
      subscription.remove();
      unsubscribe();
    };
  }, [deps, sync]);

  const value = useMemo<RemindersValue>(
    () => ({
      on,
      permission,
      setOn: async (next) => {
        await setRemindersOn(deps, next);
        setOnState(next);
        if (next) setPermission(await askPermission());
        sync();
      },
      allow: async () => {
        setPermission(await askPermission());
        sync();
      },
      refreshPermission: () => void permissionState().then(setPermission),
    }),
    [on, permission, deps, sync],
  );
  return <RemindersContext value={value}>{children}</RemindersContext>;
}

/**
 * Opens the record of a reminder the user tapped, also when the tap started the app. Rendered
 * inside the lock (EP-029), so the record opens only behind it.
 */
export function ReminderOpener() {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!response) return;
    const id = response.notification.request.identifier;
    if (opened.current === id) return;
    opened.current = id;
    const data = response.notification.request.content.data as {
      kind?: 'occurrence' | 'debt' | 'cardDue';
      ruleId?: string;
      debtId?: string;
      walletId?: string;
    };
    if (data.kind !== 'occurrence' && data.kind !== 'debt' && data.kind !== 'cardDue') return;
    router.push(
      reminderTarget({
        kind: data.kind,
        ruleId: data.ruleId,
        debtId: data.debtId,
        walletId: data.walletId,
      }),
    );
    void Notifications.clearLastNotificationResponseAsync();
  }, [response, router]);
  return null;
}
