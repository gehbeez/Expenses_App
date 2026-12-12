// EP-033 web reminders (ADR-043): shown only while a tab of the app is open. The page checks on
// open, on return and on the catch-up timer, and shows each reminder whose time has come and whose
// date has not, once, whichever tab gets there first. Nothing is scheduled ahead: browsers cannot
// fire a notification with every tab closed without a push server, which is not used.
import type { ReminderNotice } from '@expense-planner/application';
import { reminderText, type Language } from '@expense-planner/ui';
import { debtHref } from '../debts/parts.ts';
import { ruleHref } from '../recurring/parts.ts';
import { walletHref } from '../transactions/parts.ts';

export type PermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

/** Ids already shown, kept with their due time so the list never grows without end. */
export const SHOWN_KEY = 'ep.remindersShown';

export function permissionState(): PermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

/** Asks once, when the user turns a reminder on (never at start-up). */
export async function askPermission(): Promise<PermissionState> {
  const state = permissionState();
  if (state !== 'default') return state;
  try {
    return await Notification.requestPermission();
  } catch {
    return permissionState();
  }
}

function readShown(): Record<string, string> {
  try {
    const value = JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? '{}') as unknown;
    return value && typeof value === 'object' ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeShown(shown: Record<string, string>): void {
  try {
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify(shown));
  } catch {
    // Storage blocked: a reminder may show again in another tab.
  }
}

/** Where a reminder opens: the rule's detail on S20, the debt on S15, or the credit wallet (S07). */
export function reminderUrl(r: ReminderNotice): string {
  if (r.kind === 'debt') return debtHref(r.debtId);
  if (r.kind === 'cardDue') return walletHref(r.walletId);
  return ruleHref(r.ruleId);
}

/** The reminders to show now: their time has come, their date has not, and none was shown. */
export function dueNow(
  notices: readonly ReminderNotice[],
  now: string,
  shown: Record<string, string>,
): ReminderNotice[] {
  return notices.filter((r) => r.fireAt <= now && now < r.dueAt && !(r.id in shown));
}

async function show(r: ReminderNotice, language: Language, open: (url: string) => void) {
  const { title, body } = reminderText(r, language);
  const options: NotificationOptions = {
    body,
    tag: r.id,
    data: { url: reminderUrl(r) },
    lang: language,
    dir: language === 'ar' ? 'rtl' : 'ltr',
  };
  const registration =
    'serviceWorker' in navigator && navigator.serviceWorker.controller
      ? await navigator.serviceWorker.getRegistration()
      : undefined;
  if (registration) {
    await registration.showNotification(title, options);
    return;
  }
  const notification = new Notification(title, options);
  notification.onclick = () => {
    window.focus();
    open(reminderUrl(r));
    notification.close();
  };
}

async function showDue(
  notices: readonly ReminderNotice[],
  now: string,
  language: Language,
  open: (url: string) => void,
): Promise<number> {
  const shown = readShown();
  // Forget ids whose date has passed.
  for (const [id, dueAt] of Object.entries(shown)) if (dueAt <= now) delete shown[id];
  const due = dueNow(notices, now, shown);
  for (const r of due) shown[r.id] = r.dueAt;
  writeShown(shown);
  for (const r of due) {
    try {
      await show(r, language, open);
    } catch {
      // A browser that refuses one notification leaves the others to show.
    }
  }
  return due.length;
}

/**
 * Shows what has come due. With a Web Lock (as sync uses, EP-021), only one tab looks at a time,
 * so two tabs never show the same reminder.
 */
export async function showDueReminders(
  notices: readonly ReminderNotice[],
  now: string,
  language: Language,
  open: (url: string) => void,
): Promise<number> {
  if (permissionState() !== 'granted' || notices.length === 0) return 0;
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return showDue(notices, now, language, open);
  return locks.request('ep-reminders', () => showDue(notices, now, language, open));
}
