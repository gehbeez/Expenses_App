import { z } from 'zod';

/**
 * Local reminders (EP-033, ADR-043): how many days before its date a recurring occurrence or a
 * debt's due date is reminded of. 0 is on the day. Kept on the rule or the debt as an optional
 * field (ADR-018): absent or null means no reminder. A reminder never posts or changes anything.
 */
export const REMINDER_DAYS = [0, 1, 2, 3, 7] as const;
export const ReminderDaysSchema = z.literal([...REMINDER_DAYS]);
export type ReminderDays = (typeof REMINDER_DAYS)[number];

/** Preselected when the user turns a reminder on (D3). */
export const DEFAULT_REMINDER_DAYS: ReminderDays = 1;

/** Whether this device shows reminders (a device setting, ADR-043); null means on. */
export const RemindersSwitchSchema = z.enum(['on', 'off']);
export type RemindersSwitch = z.infer<typeof RemindersSwitchSchema>;
