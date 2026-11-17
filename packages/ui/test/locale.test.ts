import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LANGUAGE,
  directionOf,
  formatDateTime,
  formatDayHeading,
  formatMonth,
  formatTime,
  formatLocalDate,
  formatShortDate,
  intlLocaleOf,
  parseLanguage,
  planLanguageChange,
} from '../src/index.ts';

describe('languages (ADR-011)', () => {
  it('defaults to English', () => {
    expect(DEFAULT_LANGUAGE).toBe('en');
  });

  it('maps each language to its direction', () => {
    expect(directionOf('en')).toBe('ltr');
    expect(directionOf('ar')).toBe('rtl');
  });

  it('formats Arabic numerals with Western digits', () => {
    expect(intlLocaleOf('ar')).toBe('ar-SA-u-nu-latn');
    expect(new Intl.NumberFormat(intlLocaleOf('ar')).format(1234567)).toMatch(/^[0-9,]+$/);
    expect(
      new Intl.DateTimeFormat(intlLocaleOf('ar'), { year: 'numeric' }).format(new Date(0)),
    ).toMatch(/[0-9]{4}/);
  });

  it('parses only supported languages', () => {
    expect(parseLanguage('ar')).toBe('ar');
    expect(parseLanguage('en')).toBe('en');
    expect(parseLanguage('fr')).toBeNull();
    expect(parseLanguage(undefined)).toBeNull();
    expect(parseLanguage(1)).toBeNull();
  });
});

describe('planLanguageChange (ADR-013)', () => {
  it('does nothing when the language stays', () => {
    expect(planLanguageChange('ar', 'ar', 'native')).toBe('none');
    expect(planLanguageChange('en', 'en', 'web')).toBe('none');
  });

  it('reloads on mobile only when the direction changes', () => {
    expect(planLanguageChange('en', 'ar', 'native')).toBe('reload');
    expect(planLanguageChange('ar', 'en', 'native')).toBe('reload');
  });

  it('applies in place on the web', () => {
    expect(planLanguageChange('en', 'ar', 'web')).toBe('apply');
    expect(planLanguageChange('ar', 'en', 'web')).toBe('apply');
  });
});

describe('formatLocalDate (ADR-005, ADR-011)', () => {
  it('formats the calendar date without shifting it, Western digits in Arabic', () => {
    expect(formatLocalDate('2026-11-04', 'en')).toBe('Nov 4, 2026');
    const ar = formatLocalDate('2026-11-04', 'ar');
    expect(ar).toContain('4');
    expect(ar).toContain('2026');
    expect(ar).not.toMatch(/[\u0660-\u0669]/);
    expect(formatLocalDate('2026-01-01', 'en')).toBe('Jan 1, 2026');
  });
});

describe('formatDateTime (ADR-005)', () => {
  it('shows the instant in its recorded zone, Western digits in Arabic', () => {
    expect(formatDateTime('2026-11-03T21:30:00.000Z', 'Asia/Riyadh', 'en')).toBe(
      'Nov 4, 2026, 12:30 AM',
    );
    const ar = formatDateTime('2026-11-03T21:30:00.000Z', 'Asia/Riyadh', 'ar');
    expect(ar).toContain('2026');
    expect(ar).not.toMatch(/[\u0660-\u0669]/);
  });
});

describe('S03 day headings and times (EP-011)', () => {
  it('shows the weekday with the date and the time in the recorded zone', () => {
    expect(formatDayHeading('2026-11-04', 'en')).toBe('Wed, Nov 4, 2026');
    expect(formatTime('2026-11-03T21:30:00.000Z', 'Asia/Riyadh', 'en')).toBe('12:30 AM');
  });

  it('uses Western digits in Arabic (ADR-011)', () => {
    expect(formatDayHeading('2026-11-04', 'ar')).toMatch(/4/);
    expect(formatDayHeading('2026-11-04', 'ar')).not.toMatch(/[\u0660-\u0669]/);
    expect(formatTime('2026-11-03T21:30:00.000Z', 'Asia/Riyadh', 'ar')).toMatch(/12:30/);
  });
});

describe('formatMonth (EP-013)', () => {
  it('names the month with Western digits in both languages', () => {
    expect(formatMonth('2026-11', 'en')).toBe('November 2026');
    expect(formatMonth('2026-11', 'ar')).toMatch(/2026/);
  });
});

describe('formatShortDate (chart labels)', () => {
  it('drops the year and keeps Western digits in Arabic', () => {
    expect(formatShortDate('2026-11-04', 'en')).toBe('Nov 4');
    const ar = formatShortDate('2026-11-04', 'ar');
    expect(ar).toContain('4');
    expect(ar).not.toContain('2026');
    expect(ar).not.toMatch(/[\u0660-\u0669]/);
  });
});
