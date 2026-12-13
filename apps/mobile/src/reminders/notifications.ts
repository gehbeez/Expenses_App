// EP-033 Android reminders (ADR-043): local notifications scheduled through expo-notifications.
// They fire offline with the app closed; the system restores them after a restart. No exact-alarm
// permission is asked for, so one may come a few minutes late. Nothing here posts anything.
import type { ReminderNotice } from '@expense-planner/application';
import { reminderText, translate, type Language } from '@expense-planner/ui';
import * as Notifications from 'expo-notifications';

export type PermissionState = 'granted' | 'denied' | 'default';

export const CHANNEL_ID = 'reminders';

/** Where a reminder opens: the rule's detail on S20, the debt on S15, or the card's wallet on S07. */
export function reminderTarget(
  r: Pick<ReminderNotice, 'kind'> & {
    ruleId?: string | undefined;
    debtId?: string | undefined;
    walletId?: string | undefined;
  },
): { pathname: '/recurring-rule' | '/debt'; params: { id: string } } | string {
  if (r.kind === 'cardDue') return `/wallets/${r.walletId ?? ''}`;
  return r.kind === 'debt'
    ? { pathname: '/debt', params: { id: r.debtId ?? '' } }
    : { pathname: '/recurring-rule', params: { id: r.ruleId ?? '' } };
}

let configured = false;

/** Shows a reminder that comes while the app is open, too. */
export function configureNotifications(): void {
  if (configured) return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: () =>
      Promise.resolve({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
  });
}

export async function permissionState(): Promise<PermissionState> {
  const { status } = await Notifications.getPermissionsAsync();
  return status === Notifications.PermissionStatus.GRANTED
    ? 'granted'
    : status === Notifications.PermissionStatus.DENIED
      ? 'denied'
      : 'default';
}

/** Asks once, when the user turns a reminder on (never at start-up). */
export async function askPermission(): Promise<PermissionState> {
  const current = await Notifications.getPermissionsAsync();
  if (current.status === Notifications.PermissionStatus.GRANTED || !current.canAskAgain) {
    return permissionState();
  }
  await Notifications.requestPermissionsAsync();
  return permissionState();
}

/**
 * Replaces what is scheduled with `notices`: each one still to fire, at its time, named and
 * worded in the app's language, never with an amount (D6).
 */
export async function scheduleReminders(
  notices: readonly ReminderNotice[],
  now: string,
  language: Language,
): Promise<number> {
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: translate(language, 'reminder.channel'),
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (notices.length === 0 || (await permissionState()) !== 'granted') return 0;
  let scheduled = 0;
  for (const r of notices) {
    if (r.fireAt <= now) continue;
    const { title, body } = reminderText(r, language);
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: {
        title,
        body,
        data: {
          kind: r.kind,
          ...(r.kind === 'debt'
            ? { debtId: r.debtId }
            : r.kind === 'cardDue'
              ? { walletId: r.walletId }
              : { ruleId: r.ruleId }),
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(r.fireAt),
        channelId: CHANNEL_ID,
      },
    });
    scheduled += 1;
  }
  return scheduled;
}
