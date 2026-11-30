// EP-096: Hijri (Umm al-Qura) dates for display only (ADR-005 is unchanged: stored dates, periods
// and reports stay Gregorian). The month lengths come from hijriTable.ts (D1), so web and Android
// give the same answer without relying on Intl calendars.
import { HIJRI_FIRST_YEAR, HIJRI_MONTHS, HIJRI_START_DAY } from './hijriTable.ts';
import type { Language } from './locale.ts';

export interface HijriDate {
  year: number;
  /** 1 (Muharram) to 12 (Dhu al-Hijjah). */
  month: number;
  day: number;
}

const DAY_MS = 86_400_000;
const YEARS = HIJRI_MONTHS.length / 3;

/** Day number (since 1970-01-01) of the first day of each month, plus the day after the last. */
let monthStarts: Int32Array | null = null;
function starts(): Int32Array {
  if (monthStarts) return monthStarts;
  const out = new Int32Array(YEARS * 12 + 1);
  let day = HIJRI_START_DAY;
  for (let y = 0; y < YEARS; y++) {
    const bits = Number.parseInt(HIJRI_MONTHS.slice(y * 3, y * 3 + 3), 16);
    for (let m = 0; m < 12; m++) {
      out[y * 12 + m] = day;
      day += bits & (1 << m) ? 30 : 29;
    }
  }
  out[YEARS * 12] = day;
  monthStarts = out;
  return out;
}

/** The Hijri date of a local date (YYYY-MM-DD), or null outside 1356 to 1500 AH. */
export function hijriOf(localDate: string): HijriDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!m) return null;
  const day = Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
  const s = starts();
  if (day < s[0]! || day >= s[s.length - 1]!) return null;
  // Binary search for the last month starting on or before the day.
  let lo = 0;
  let hi = s.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid]! <= day) lo = mid;
    else hi = mid - 1;
  }
  return {
    year: HIJRI_FIRST_YEAR + Math.floor(lo / 12),
    month: (lo % 12) + 1,
    day: day - s[lo]! + 1,
  };
}

/** Month names as ICU spells them (D5). */
const MONTHS: Record<Language, readonly string[]> = {
  en: [
    'Muharram',
    'Safar',
    'Rabiʻ I',
    'Rabiʻ II',
    'Jumada I',
    'Jumada II',
    'Rajab',
    'Shaʻban',
    'Ramadan',
    'Shawwal',
    'Dhuʻl-Qiʻdah',
    'Dhuʻl-Hijjah',
  ],
  ar: [
    'محرم',
    'صفر',
    'ربيع الأول',
    'ربيع الآخر',
    'جمادى الأولى',
    'جمادى الآخرة',
    'رجب',
    'شعبان',
    'رمضان',
    'شوال',
    'ذو القعدة',
    'ذو الحجة',
  ],
};

/** "19 Jumada II 1448 AH" / "19 جمادى الآخرة 1448 هـ" (Western digits, ADR-011), or null. */
export function formatHijri(localDate: string, language: Language): string | null {
  const h = hijriOf(localDate);
  if (!h) return null;
  const era = language === 'ar' ? 'هـ' : 'AH';
  return `${String(h.day)} ${MONTHS[language][h.month - 1]!} ${String(h.year)} ${era}`;
}

/** Display options for dates (EP-096): with `hijri`, a date also shows its Hijri date. */
export interface DateOptions {
  hijri?: boolean;
}

/** Separator between the Gregorian and the Hijri date (D5). */
export const HIJRI_SEPARATOR = ' · ';

/** Appends the Hijri date of `localDate` to `text` when asked and when it is in the table. */
export function withHijri(
  text: string,
  localDate: string,
  language: Language,
  options?: DateOptions,
): string {
  if (!options?.hijri) return text;
  const hijri = formatHijri(localDate, language);
  return hijri === null ? text : `${text}${HIJRI_SEPARATOR}${hijri}`;
}
