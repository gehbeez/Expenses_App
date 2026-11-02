import type { IanaTimeZone, LocalDate, UtcTimestamp } from '@expense-planner/contracts';
import { DomainError } from './errors.ts';

// Western digits and the Gregorian calendar regardless of the device locale (ADR-005, ADR-011).
const LOCALE = 'en-US-u-nu-latn-ca-gregory';

/** Local calendar date of a UTC instant in an IANA time zone, as YYYY-MM-DD (ADR-005). */
export function localDateOf(instant: UtcTimestamp, timeZone: IanaTimeZone): LocalDate {
  const epochMs = Date.parse(instant);
  if (Number.isNaN(epochMs)) {
    throw new DomainError('VALIDATION_FAILED', `not a timestamp: ${instant}`);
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
    throw new DomainError('VALIDATION_FAILED', `unknown time zone: ${timeZone}`);
  }
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
