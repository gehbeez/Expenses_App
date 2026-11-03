import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LANGUAGE,
  directionOf,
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
