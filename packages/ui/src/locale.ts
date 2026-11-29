import { withHijri, type DateOptions } from './hijri.ts';

// Interface languages and their direction (ADR-011, ADR-013). Display only: stored values
// stay locale-independent.

export const LANGUAGES = ['en', 'ar'] as const;
export type Language = (typeof LANGUAGES)[number];
export type Direction = 'ltr' | 'rtl';

/** ADR-011: English is preselected. */
export const DEFAULT_LANGUAGE: Language = 'en';

const DIRECTIONS: Record<Language, Direction> = { en: 'ltr', ar: 'rtl' };

/** ADR-011: Arabic screens use Western digits, so every numeral uses `nu-latn`. */
const INTL_LOCALES: Record<Language, string> = { en: 'en', ar: 'ar-SA-u-nu-latn' };

export function directionOf(language: Language): Direction {
  return DIRECTIONS[language];
}

/** BCP 47 tag for `Intl` formatters (amounts, dates, counts). */
export function intlLocaleOf(language: Language): string {
  return INTL_LOCALES[language];
}

export function parseLanguage(value: unknown): Language | null {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
    ? (value as Language)
    : null;
}

/** Saved language choice (ADR-013). Moves into SettingsRepository with EP-008/EP-024. */
export interface LanguagePreferenceStore {
  load(): Promise<Language | null>;
  save(language: Language): Promise<void>;
}

/**
 * ADR-013: what a language change needs. `reload` only on mobile when the direction
 * changes; the web always applies in place.
 */
export type LanguageChange = 'none' | 'apply' | 'reload';

export function planLanguageChange(
  current: Language,
  next: Language,
  platform: 'web' | 'native',
): LanguageChange {
  if (current === next) return 'none';
  if (platform === 'native' && directionOf(current) !== directionOf(next)) return 'reload';
  return 'apply';
}

/**
 * A calendar date (YYYY-MM-DD, ADR-005) for display, e.g. "4 Nov 2026" / "4 نوفمبر 2026",
 * with Western digits on Arabic screens (ADR-011). Formatted in UTC so the date never shifts.
 */
export function formatLocalDate(
  localDate: string,
  language: Language,
  options?: DateOptions,
): string {
  const [y, m, d] = localDate.split('-').map(Number) as [number, number, number];
  const text = new Intl.DateTimeFormat(intlLocaleOf(language), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
  return withHijri(text, localDate, language, options);
}

/** The local date (YYYY-MM-DD) of an instant in a time zone, Gregorian with Western digits. */
function localDateIn(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US-u-nu-latn-ca-gregory', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * An instant shown in its recorded time zone (ADR-005), e.g. "Nov 4, 2026, 12:30 AM", with
 * Western digits on Arabic screens (ADR-011).
 */
export function formatDateTime(
  instant: string,
  timeZone: string,
  language: Language,
  options?: DateOptions,
): string {
  const text = new Intl.DateTimeFormat(intlLocaleOf(language), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(instant));
  return options?.hijri ? withHijri(text, localDateIn(instant, timeZone), language, options) : text;
}

/** S03 day heading with the weekday, e.g. "Wed, Nov 4, 2026" (Western digits in Arabic). */
export function formatDayHeading(
  localDate: string,
  language: Language,
  options?: DateOptions,
): string {
  const [y, m, d] = localDate.split('-').map(Number) as [number, number, number];
  const text = new Intl.DateTimeFormat(intlLocaleOf(language), {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
  return withHijri(text, localDate, language, options);
}

/** Time of an instant in its recorded zone (ADR-005), e.g. "12:30 AM". */
export function formatTime(instant: string, timeZone: string, language: Language): string {
  return new Intl.DateTimeFormat(intlLocaleOf(language), {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(instant));
}

/** A calendar month "YYYY-MM" as "November 2026" (Western digits in Arabic, ADR-011). */
export function formatMonth(month: string, language: Language): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(intlLocaleOf(language), {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** A calendar date without the year, e.g. "4 Nov" / "4 نوفمبر", for chart labels (ADR-011). */
export function formatShortDate(localDate: string, language: Language): string {
  const [y, m, d] = localDate.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(intlLocaleOf(language), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Short weekday name, 0 for Sunday ("Sun", "الأحد"), for calendar headings (EP-033). */
export function formatWeekdayShort(weekday: number, language: Language): string {
  // 4 January 1970 was a Sunday.
  return new Intl.DateTimeFormat(intlLocaleOf(language), {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(1970, 0, 4 + weekday)));
}
