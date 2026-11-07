import type {
  IanaTimeZone,
  LocalDate,
  RecurringRule,
  RecurringRuleVersion,
  RecurringSchedule,
  UtcTimestamp,
  Uuid,
} from '@expense-planner/contracts';
import { DomainError } from './errors.ts';
import type { IdGenerator } from './ports.ts';
import { instantOf, localDateOf } from './time.ts';
import { uuidV5 } from './uuidV5.ts';

// Recurrence engine (ADR-016, ADR-027): pure, with no clock or random source. Dates are local
// calendar dates in the rule's zone, worked out on day numbers so time zones never shift them.

const DAY_MS = 86_400_000;
const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(date: LocalDate): [number, number, number] {
  const match = LOCAL_DATE.exec(date);
  if (!match) throw new DomainError('VALIDATION_ERROR', `not a local date: ${date}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Days since 1970-01-01. */
export function dayNumber(date: LocalDate): number {
  const [y, m, d] = parts(date);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

export function dateOfDay(day: number): LocalDate {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return dateOfDay(dayNumber(date) + days);
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 0 is Sunday. 1970-01-01 was a Thursday. */
function weekdayOf(day: number): number {
  return (((day + 4) % 7) + 7) % 7;
}

/** Whether a schedule falls on a date (its end is not checked here). */
export function scheduledOn(schedule: RecurringSchedule, date: LocalDate): boolean {
  if (date < schedule.anchorDate) return false;
  const day = dayNumber(date);
  const anchor = dayNumber(schedule.anchorDate);
  const { interval } = schedule;
  const [y, m, d] = parts(date);
  const [ay, am] = parts(schedule.anchorDate);
  const onDay = () => d === Math.min(schedule.dayOfMonth as number, lastDayOfMonth(y, m));
  switch (schedule.frequency) {
    case 'daily':
      return (day - anchor) % interval === 0;
    case 'weekly': {
      const weekday = weekdayOf(day);
      if (!schedule.weekdays.includes(weekday)) return false;
      const weeks = (day - weekday - (anchor - weekdayOf(anchor))) / 7;
      return weeks % interval === 0;
    }
    case 'monthly':
      return ((y - ay) * 12 + (m - am)) % interval === 0 && onDay();
    case 'yearly':
      return (y - ay) % interval === 0 && m === schedule.month && onDay();
  }
}

/** The version in force on a date: the latest `effectiveFrom` on or before it. */
export function versionOn<V extends Pick<RecurringRuleVersion, 'effectiveFrom'>>(
  versions: readonly V[],
  date: LocalDate,
): V | null {
  let found: V | null = null;
  for (const v of versions) {
    if (v.effectiveFrom <= date && (found === null || v.effectiveFrom >= found.effectiveFrom)) {
      found = v;
    }
  }
  return found;
}

/** The instant an occurrence is dated at: its scheduled date at the schedule's time (ADR-016). */
export function scheduledInstant(
  date: LocalDate,
  schedule: Pick<RecurringSchedule, 'localTime'>,
  timeZone: IanaTimeZone,
): UtcTimestamp {
  return instantOf(`${date}T${schedule.localTime}`, timeZone);
}

export interface ScheduledDate {
  date: LocalDate;
  version: RecurringRuleVersion;
}

export interface ScanInput {
  rule: Pick<RecurringRule, 'timeZone' | 'resumedAt'>;
  versions: readonly RecurringRuleVersion[];
  /** The latest scheduled date that already has an occurrence, or null. */
  lastDate: LocalDate | null;
  /** Occurrences the rule already has, for a count end. */
  existingCount: number;
}

/** Longest gap between two dates of any schedule, plus a margin: a scan this long finds one. */
function horizonDays(versions: readonly RecurringRuleVersion[]): number {
  const longest = Math.max(1, ...versions.map((v) => v.schedule.interval));
  return longest * 366 + 31;
}

/**
 * Scheduled dates after `lastDate`, in order, up to `through` (inclusive), each with the version
 * in force on it. Dates scheduled at or before `rule.resumedAt` are left out: they passed during a
 * pause (ADR-016). A version's end date and a count end stop the scan.
 */
export function scheduledDates(
  input: ScanInput,
  through: LocalDate,
  limit = Number.POSITIVE_INFINITY,
): ScheduledDate[] {
  const { rule, versions } = input;
  if (versions.length === 0) return [];
  const first = versions.reduce((a, v) => (v.effectiveFrom < a ? v.effectiveFrom : a), through);
  const start = input.lastDate === null ? first : addDays(input.lastDate, 1);
  const found: ScheduledDate[] = [];
  let count = input.existingCount;
  const end = dayNumber(through);
  for (let day = dayNumber(start); day <= end && found.length < limit; day++) {
    const date = dateOfDay(day);
    const version = versionOn(versions, date);
    if (!version) continue;
    const { schedule } = version;
    if (schedule.end.kind === 'until' && date > schedule.end.date) continue;
    if (schedule.end.kind === 'count' && count >= schedule.end.count) break;
    if (!scheduledOn(schedule, date)) continue;
    if (
      rule.resumedAt !== null &&
      scheduledInstant(date, schedule, rule.timeZone) <= rule.resumedAt
    ) {
      continue;
    }
    found.push({ date, version });
    count += 1;
  }
  return found;
}

/** Scheduled dates whose time has come (D2): at or before `now` in the rule's zone. */
export function dueDates(input: ScanInput, now: UtcTimestamp): ScheduledDate[] {
  const today = localDateOf(now, input.rule.timeZone);
  return scheduledDates(input, today).filter(
    (s) => scheduledInstant(s.date, s.version.schedule, input.rule.timeZone) <= now,
  );
}

/**
 * The next scheduled date after `lastDate` that is still to come after `now`, or null when the
 * rule has none left (it is completed).
 */
export function nextScheduledDate(input: ScanInput, now: UtcTimestamp): ScheduledDate | null {
  // Today's date may still be to come, so the scan starts with it.
  const yesterday = addDays(localDateOf(now, input.rule.timeZone), -1);
  const lastDate =
    input.lastDate !== null && input.lastDate > yesterday ? input.lastDate : yesterday;
  const through = addDays(lastDate, horizonDays(input.versions) + 1);
  const candidates = scheduledDates({ ...input, lastDate }, through, 2);
  return (
    candidates.find(
      (s) => scheduledInstant(s.date, s.version.schedule, input.rule.timeZone) > now,
    ) ?? null
  );
}

/**
 * Scheduled dates still to come after `now`, up to `through` (inclusive), for the Upcoming view
 * (EP-032). They are projections only: nothing is created and nothing counts as actual. Dates
 * already due but not yet generated are left to the catch-up, which runs before this is shown.
 */
export function upcomingDates(
  input: ScanInput,
  now: UtcTimestamp,
  through: LocalDate,
): ScheduledDate[] {
  const yesterday = addDays(localDateOf(now, input.rule.timeZone), -1);
  const lastDate =
    input.lastDate !== null && input.lastDate > yesterday ? input.lastDate : yesterday;
  return scheduledDates({ ...input, lastDate }, through).filter(
    (s) => scheduledInstant(s.date, s.version.schedule, input.rule.timeZone) > now,
  );
}

// Deterministic ids (ADR-016, ADR-027). The namespace is fixed for this app: changing it would
// give the same occurrence two ids.
const RECURRING_NAMESPACE = '247bb3ab-7763-4859-bd2a-f239076406ce';

/** The id of a rule's occurrence on a date: the same on every device and retry. */
export function occurrenceIdOf(ruleId: Uuid, scheduledDate: LocalDate): Uuid {
  return uuidV5(RECURRING_NAMESPACE, `occurrence/${ruleId}/${scheduledDate}`);
}

export interface PostingIds {
  transactionId: Uuid;
  transferId: Uuid;
  feeId: Uuid;
  idempotencyKey: Uuid;
}

/** The record ids and idempotency key of the posting of an occurrence. */
export function postingIdsOf(occurrenceId: Uuid): PostingIds {
  const of = (part: string) => uuidV5(RECURRING_NAMESPACE, `${occurrenceId}/${part}`);
  return {
    transactionId: of('transaction'),
    transferId: of('transfer'),
    feeId: of('fee'),
    idempotencyKey: of('command'),
  };
}

/** Ledger entry ids of an occurrence's posting, by entry position (ADR-027). */
export function entryIdsOf(occurrenceId: Uuid): IdGenerator {
  let position = 0;
  return {
    newId: () => uuidV5(RECURRING_NAMESPACE, `${occurrenceId}/entry/${String(position++)}`),
  };
}
