import type {
  IanaTimeZone,
  LocalDate,
  RecurringOccurrence,
  RecurringRule,
  RecurringRuleVersion,
  ReminderDays,
  UtcTimestamp,
  Uuid,
} from '@expense-planner/contracts';
import {
  addDays,
  dayNumber,
  dateOfDay,
  scheduledInstant,
  upcomingDates,
  type ScanInput,
} from './recurrence.ts';
import { instantOf, localDateOf } from './time.ts';

// Local reminders (EP-033, ADR-043): worked out from the data, never stored. Pure, with no clock:
// `now` is passed in. A reminder only reminds; nothing here posts or changes a record.

/** Reminders are scheduled this many days ahead, at most this many (ADR-043). */
export const REMINDER_WINDOW_DAYS = 30;
export const REMINDER_LIMIT = 50;
/** A debt's reminder comes at this time in the profile's zone (D2). */
export const DEBT_REMINDER_TIME = '09:00';

export type Reminder =
  | {
      kind: 'occurrence';
      /** Derived from what it is about, so rescheduling never shows one twice. */
      id: string;
      fireAt: UtcTimestamp;
      /** When the occurrence is due; the reminder is pointless after it. */
      dueAt: UtcTimestamp;
      date: LocalDate;
      daysBefore: ReminderDays;
      ruleId: Uuid;
      occurrenceId: Uuid;
      automatic: boolean;
    }
  | {
      kind: 'debt';
      id: string;
      fireAt: UtcTimestamp;
      dueAt: UtcTimestamp;
      date: LocalDate;
      daysBefore: ReminderDays;
      debtId: Uuid;
      /**
       * EP-038 (D7, Q3): an installment of the debt's schedule, and whether this is the one
       * reminder 1 day after its due date. Absent for a debt's single due date (EP-033).
       */
      installment?: { itemId: Uuid; overdue: boolean };
    }
  | {
      /** EP-041 (D12): a credit wallet's payment due date. Names no amount (ADR-043, D6). */
      kind: 'cardDue';
      id: string;
      fireAt: UtcTimestamp;
      dueAt: UtcTimestamp;
      date: LocalDate;
      daysBefore: ReminderDays;
      walletId: Uuid;
    };

/** EP-041: a credit wallet's next payment due date with its reminder choice. */
export interface CardDueReminderInput {
  walletId: Uuid;
  dueDate: LocalDate;
  reminderDaysBefore: ReminderDays;
}

export interface RuleReminderInput {
  scan: ScanInput & {
    rule: Pick<
      RecurringRule,
      | 'id'
      | 'status'
      | 'postingMode'
      | 'timeZone'
      | 'resumedAt'
      | 'pausedUntil'
      | 'reminderDaysBefore'
    >;
    versions: readonly RecurringRuleVersion[];
  };
  /** The rule's pending occurrences: one made early is still to come. */
  pending: readonly Pick<RecurringOccurrence, 'id' | 'scheduledDate' | 'versionId'>[];
  /** Ids of occurrences, for dates still to come. */
  occurrenceIdOf: (date: LocalDate) => Uuid;
}

export interface DebtReminderInput {
  id: Uuid;
  dueDate: LocalDate;
  reminderDaysBefore: ReminderDays | null | undefined;
}

/**
 * EP-038 (D7, Q3): an installment still not fully paid, of an open debt. Paid, cancelled, settled
 * and superseded items are never passed in, so they never remind.
 */
export interface InstallmentReminderInput {
  debtId: Uuid;
  itemId: Uuid;
  dueDate: LocalDate;
  reminderDaysBefore: ReminderDays | null | undefined;
  overdueReminder: boolean;
}

/** An installment's reminders: before or on its date, and once 1 day after it when asked for. */
function installmentReminders(i: InstallmentReminderInput, timeZone: IanaTimeZone): Reminder[] {
  const out: Reminder[] = [];
  const dueAt = instantOf(`${addDays(i.dueDate, 1)}T00:00`, timeZone);
  if (i.reminderDaysBefore !== null && i.reminderDaysBefore !== undefined) {
    out.push({
      kind: 'debt',
      id: `installment/${i.itemId}/${String(i.reminderDaysBefore)}`,
      fireAt: instantOf(
        `${addDays(i.dueDate, -i.reminderDaysBefore)}T${DEBT_REMINDER_TIME}`,
        timeZone,
      ),
      dueAt,
      date: i.dueDate,
      daysBefore: i.reminderDaysBefore,
      debtId: i.debtId,
      installment: { itemId: i.itemId, overdue: false },
    });
  }
  if (i.overdueReminder) {
    out.push({
      kind: 'debt',
      id: `installment/${i.itemId}/overdue`,
      fireAt: instantOf(`${addDays(i.dueDate, 1)}T${DEBT_REMINDER_TIME}`, timeZone),
      // Shown once: pointless after the day it fires on.
      dueAt: instantOf(`${addDays(i.dueDate, 2)}T00:00`, timeZone),
      date: i.dueDate,
      daysBefore: 0,
      debtId: i.debtId,
      installment: { itemId: i.itemId, overdue: true },
    });
  }
  return out;
}

/**
 * The instant a rule paused until `date` counts as resumed: just before that date starts in its
 * zone, so an occurrence scheduled on the date itself is generated (ADR-027, "on or after it").
 */
export function resumeInstantOf(date: LocalDate, timeZone: IanaTimeZone): UtcTimestamp {
  return new Date(Date.parse(instantOf(`${date}T00:00`, timeZone)) - 1).toISOString();
}

/** Whether a paused rule's date to resume has come, in the rule's zone. */
export function resumeIsDue(
  rule: Pick<RecurringRule, 'status' | 'pausedUntil' | 'timeZone'>,
  now: UtcTimestamp,
): boolean {
  return (
    rule.status === 'paused' &&
    typeof rule.pausedUntil === 'string' &&
    localDateOf(now, rule.timeZone) >= rule.pausedUntil
  );
}

/** Reminders of one rule; none for a stopped rule, or a paused one before its date to resume. */
function ruleReminders(
  input: RuleReminderInput,
  now: UtcTimestamp,
  through: LocalDate,
): Reminder[] {
  const { rule, versions } = input.scan;
  const daysBefore = rule.reminderDaysBefore;
  if (daysBefore === null || daysBefore === undefined) return [];
  let scan: ScanInput = input.scan;
  if (rule.status === 'paused') {
    if (typeof rule.pausedUntil !== 'string') return [];
    scan = {
      ...scan,
      rule: { ...rule, resumedAt: resumeInstantOf(rule.pausedUntil, rule.timeZone) },
    };
  } else if (rule.status !== 'active') {
    return [];
  }
  const dates = new Map<LocalDate, RecurringRuleVersion>();
  for (const { date, version } of upcomingDates(scan, now, through)) dates.set(date, version);
  const byId = new Map(versions.map((v) => [v.id, v]));
  const found: Reminder[] = [];
  const add = (date: LocalDate, version: RecurringRuleVersion, occurrenceId: Uuid) => {
    const dueAt = scheduledInstant(date, version.schedule, rule.timeZone);
    if (dueAt <= now) return;
    const fireAt = scheduledInstant(addDays(date, -daysBefore), version.schedule, rule.timeZone);
    found.push({
      kind: 'occurrence',
      id: `occurrence/${occurrenceId}/${String(daysBefore)}`,
      fireAt,
      dueAt,
      date,
      daysBefore,
      ruleId: rule.id,
      occurrenceId,
      automatic: rule.postingMode === 'automatic',
    });
  };
  for (const [date, version] of dates) add(date, version, input.occurrenceIdOf(date));
  if (rule.status === 'active') {
    for (const o of input.pending) {
      if (dates.has(o.scheduledDate) || o.scheduledDate > through) continue;
      const version = (o.versionId && byId.get(o.versionId)) || null;
      if (version) add(o.scheduledDate, version, o.id);
    }
  }
  return found;
}

/** The reminder of a debt's due date, at 09:00 in the profile's zone (D2). */
function debtReminder(debt: DebtReminderInput, timeZone: IanaTimeZone): Reminder | null {
  const daysBefore = debt.reminderDaysBefore;
  if (daysBefore === null || daysBefore === undefined) return null;
  return {
    kind: 'debt',
    id: `debt/${debt.id}/${debt.dueDate}/${String(daysBefore)}`,
    fireAt: instantOf(`${addDays(debt.dueDate, -daysBefore)}T${DEBT_REMINDER_TIME}`, timeZone),
    // The due date has passed once the next day starts.
    dueAt: instantOf(`${addDays(debt.dueDate, 1)}T00:00`, timeZone),
    date: debt.dueDate,
    daysBefore,
    debtId: debt.id,
  };
}

export interface ReminderScheduleInput {
  rules: readonly RuleReminderInput[];
  /** Open debts only: not settled, not written off, not voided; none with a schedule. */
  debts: readonly DebtReminderInput[];
  /** EP-038: unpaid installments of open debts' schedules in force. */
  installments?: readonly InstallmentReminderInput[];
  /** EP-041: credit wallets' payment due dates. */
  cardDues?: readonly CardDueReminderInput[];
  /** The profile's zone, for debts and cards. */
  timeZone: IanaTimeZone;
}

/**
 * Every reminder still to come: its occurrence or due date is after `now` and it fires within
 * the window (or has fired already: web shows those once, ADR-043). Earliest first, at most 50.
 */
export function reminderSchedule(input: ReminderScheduleInput, now: UtcTimestamp): Reminder[] {
  const today = localDateOf(now, input.timeZone);
  const horizon = dateOfDay(dayNumber(today) + REMINDER_WINDOW_DAYS);
  // An occurrence a week after the window still reminds inside it.
  const through = addDays(horizon, 8);
  const horizonInstant = instantOf(`${addDays(horizon, 1)}T00:00`, input.timeZone);
  const all: Reminder[] = [];
  for (const rule of input.rules) all.push(...ruleReminders(rule, now, through));
  for (const debt of input.debts) {
    const reminder = debtReminder(debt, input.timeZone);
    if (reminder && reminder.dueAt > now) all.push(reminder);
  }
  for (const installment of input.installments ?? []) {
    for (const r of installmentReminders(installment, input.timeZone)) {
      if (r.dueAt > now) all.push(r);
    }
  }
  for (const card of input.cardDues ?? []) {
    const r: Reminder = {
      kind: 'cardDue',
      id: `card-due/${card.walletId}/${card.dueDate}/${String(card.reminderDaysBefore)}`,
      fireAt: instantOf(
        `${addDays(card.dueDate, -card.reminderDaysBefore)}T${DEBT_REMINDER_TIME}`,
        input.timeZone,
      ),
      dueAt: instantOf(`${addDays(card.dueDate, 1)}T00:00`, input.timeZone),
      date: card.dueDate,
      daysBefore: card.reminderDaysBefore,
      walletId: card.walletId,
    };
    if (r.dueAt > now) all.push(r);
  }
  return all
    .filter((r) => r.fireAt < horizonInstant)
    .sort((a, b) => (a.fireAt < b.fireAt ? -1 : a.fireAt > b.fireAt ? 1 : a.id < b.id ? -1 : 1))
    .slice(0, REMINDER_LIMIT);
}

/**
 * The weeks of a calendar month (S20 Calendar, EP-033): seven days a week from `weekStart`
 * (0 is Sunday, D7), with null outside the month. Left to right in data; the screen mirrors it.
 */
export function calendarMonth(
  year: number,
  month: number,
  weekStart: number,
): (LocalDate | null)[][] {
  const first = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const start = dayNumber(first);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weekday = (((start + 4) % 7) + 7) % 7;
  const lead = (weekday - weekStart + 7) % 7;
  const weeks: (LocalDate | null)[][] = [];
  let week: (LocalDate | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 0; d < days; d++) {
    week.push(dateOfDay(start + d));
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length > 0)
    weeks.push([...week, ...Array.from({ length: 7 - week.length }, () => null)]);
  return weeks;
}
