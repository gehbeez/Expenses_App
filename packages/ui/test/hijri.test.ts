// EP-096: the Umm al-Qura table against Node's ICU, day by day, and the date formats.
import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  formatDayHeading,
  formatHijri,
  formatLocalDate,
  hijriOf,
} from '../src/index.ts';

const DAY = 86_400_000;
const iso = (days: number) => new Date(days * DAY).toISOString().slice(0, 10);

describe('hijriOf', () => {
  it('equals ICU islamic-umalqura on every day from 1937-03-14 to 2077-11-16 (D1)', () => {
    const icu = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const first = Date.UTC(1937, 2, 14) / DAY;
    const last = Date.UTC(2077, 10, 16) / DAY;
    let checked = 0;
    for (let day = first; day <= last; day++) {
      const p = Object.fromEntries(
        icu.formatToParts(new Date(day * DAY)).map((x) => [x.type, x.value]),
      );
      const expected = {
        year: Number.parseInt(p.year!, 10),
        month: Number(p.month),
        day: Number(p.day),
      };
      const got = hijriOf(iso(day));
      if (got?.year !== expected.year || got.month !== expected.month || got.day !== expected.day) {
        expect({ date: iso(day), got }).toEqual({ date: iso(day), got: expected });
      }
      checked++;
    }
    expect(checked).toBe(last - first + 1);
    expect(checked).toBeGreaterThan(51_000);
    // About 1 s alone, but over 5 s (the default limit) while the whole repository's tests run
    // in parallel; it failed that way now and then since EP-096.
  }, 60_000);

  it('gives known dates', () => {
    expect(hijriOf('2026-02-18')).toEqual({ year: 1447, month: 9, day: 1 });
    expect(hijriOf('2026-06-16')).toEqual({ year: 1448, month: 1, day: 1 });
    expect(hijriOf('2026-11-29')).toEqual({ year: 1448, month: 6, day: 19 });
    expect(hijriOf('1937-03-14')).toEqual({ year: 1356, month: 1, day: 1 });
  });

  it('gives null outside the table and for text that is not a date', () => {
    expect(hijriOf('1937-03-13')).toBeNull();
    expect(hijriOf('2077-11-17')).toBeNull();
    expect(hijriOf('2026-11')).toBeNull();
    expect(hijriOf('')).toBeNull();
  });
});

describe('Hijri date formats (D5)', () => {
  it('formats in English and Arabic with Western digits', () => {
    expect(formatHijri('2026-11-29', 'en')).toBe('19 Jumada II 1448 AH');
    expect(formatHijri('2026-11-29', 'ar')).toBe('19 جمادى الآخرة 1448 هـ');
    expect(formatHijri('1900-01-01', 'en')).toBeNull();
  });

  it('adds the Hijri date only when asked, and keeps today’s text otherwise', () => {
    const plain = formatLocalDate('2026-11-29', 'en');
    expect(formatLocalDate('2026-11-29', 'en', { hijri: false })).toBe(plain);
    expect(formatLocalDate('2026-11-29', 'en', { hijri: true })).toBe(
      `${plain} · 19 Jumada II 1448 AH`,
    );
    expect(formatLocalDate('2026-11-29', 'ar', { hijri: true })).toBe(
      `${formatLocalDate('2026-11-29', 'ar')} · 19 جمادى الآخرة 1448 هـ`,
    );
    expect(formatDayHeading('2026-11-29', 'en', { hijri: true })).toBe(
      `${formatDayHeading('2026-11-29', 'en')} · 19 Jumada II 1448 AH`,
    );
    // Outside the table: the Gregorian date alone.
    expect(formatLocalDate('1900-01-01', 'en', { hijri: true })).toBe(
      formatLocalDate('1900-01-01', 'en'),
    );
  });

  it('uses the local date of an instant in its own time zone', () => {
    // 22:30 UTC on 28 Nov is already 29 Nov in Riyadh (UTC+3).
    const instant = '2026-11-28T22:30:00.000Z';
    expect(formatDateTime(instant, 'Asia/Riyadh', 'en', { hijri: true })).toBe(
      `${formatDateTime(instant, 'Asia/Riyadh', 'en')} · 19 Jumada II 1448 AH`,
    );
    expect(formatDateTime(instant, 'UTC', 'en', { hijri: true })).toBe(
      `${formatDateTime(instant, 'UTC', 'en')} · 18 Jumada II 1448 AH`,
    );
  });
});
