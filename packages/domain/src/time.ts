import type { IanaTimeZone, LocalDate, UtcTimestamp } from '@expense-planner/contracts';
import { DomainError } from './errors.ts';

// Western digits and the Gregorian calendar regardless of the device locale (ADR-005, ADR-011).
const LOCALE = 'en-US-u-nu-latn-ca-gregory';

/** Local calendar date of a UTC instant in an IANA time zone, as YYYY-MM-DD (ADR-005). */
export function localDateOf(instant: UtcTimestamp, timeZone: IanaTimeZone): LocalDate {
  const epochMs = Date.parse(instant);
  if (Number.isNaN(epochMs)) {
    throw new DomainError('VALIDATION_ERROR', `not a timestamp: ${instant}`);
  }
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat(LOCALE, {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(epochMs);
  } catch {
    throw new DomainError('VALIDATION_ERROR', `unknown time zone: ${timeZone}`);
  }
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Wall-clock parts of an instant in a time zone, as milliseconds of a UTC date. */
function wallClockMs(epochMs: number, timeZone: IanaTimeZone): number {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat(LOCALE, {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(epochMs);
  } catch {
    throw new DomainError('VALIDATION_ERROR', `unknown time zone: ${timeZone}`);
  }
  const n = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
}

/**
 * Local date and time ("YYYY-MM-DDTHH:mm", as S04 edits it) of an instant in a time zone
 * (ADR-005). Seconds are dropped.
 */
export function localDateTimeOf(instant: UtcTimestamp, timeZone: IanaTimeZone): string {
  const epochMs = Date.parse(instant);
  if (Number.isNaN(epochMs))
    throw new DomainError('VALIDATION_ERROR', `not a timestamp: ${instant}`);
  return new Date(wallClockMs(epochMs, timeZone)).toISOString().slice(0, 16);
}

/**
 * The UTC instant of a local date and time in a time zone (ADR-005), e.g. what the user
 * picked in S04. Daylight-saving changes follow Temporal's "compatible" rule: a skipped time
 * moves forward by the length of the gap (02:30 becomes 03:30), a repeated time takes the
 * earlier instant.
 */
export function instantOf(localDateTime: string, timeZone: IanaTimeZone): UtcTimestamp {
  const match = LOCAL_DATE_TIME.exec(localDateTime);
  if (!match) throw new DomainError('VALIDATION_ERROR', `not a local date-time: ${localDateTime}`);
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number];
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  if (new Date(wanted).toISOString().slice(0, 16) !== localDateTime) {
    throw new DomainError('VALIDATION_ERROR', `no such date-time: ${localDateTime}`);
  }
  // Offsets (wall clock minus UTC) just before and after; try the earlier one first.
  const offsets = [wanted - 36 * 3600_000, wanted + 36 * 3600_000].map(
    (probe) => wallClockMs(probe, timeZone) - probe,
  );
  for (const offset of [...new Set(offsets)].sort((a, b) => b - a)) {
    const candidate = wanted - offset;
    if (wallClockMs(candidate, timeZone) === wanted) return new Date(candidate).toISOString();
  }
  // Skipped by a daylight-saving jump: read it with the offset in force before the gap.
  return new Date(wanted - (offsets[0] as number)).toISOString();
}
