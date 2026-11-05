import { describe, expect, it } from 'vitest';
import { MESSAGES, SCREEN_IDS, translate, type MessageKey } from '../src/index.ts';

const ARABIC_INDIC = /[٠-٩۰-۹]/;

describe('message catalog', () => {
  it('has the same keys in English and Arabic', () => {
    expect(Object.keys(MESSAGES.ar).sort()).toEqual(Object.keys(MESSAGES.en).sort());
  });

  it('has no empty messages', () => {
    for (const catalog of Object.values(MESSAGES)) {
      for (const [key, value] of Object.entries(catalog)) {
        expect(value.trim(), key).not.toBe('');
      }
    }
  });

  it('uses the same placeholders in both languages', () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(MESSAGES.en) as (keyof typeof MESSAGES.en)[]) {
      expect(names(MESSAGES.ar[key]), key).toEqual(names(MESSAGES.en[key]));
    }
  });

  it('uses Western digits in Arabic messages (ADR-011)', () => {
    for (const [key, value] of Object.entries(MESSAGES.ar)) {
      expect(value, key).not.toMatch(ARABIC_INDIC);
    }
  });

  it('isolates negative numbers in Arabic text so the minus stays on the left', () => {
    // An unisolated "-300" in RTL text shows as "300-" (found on Android in EP-008).
    for (const [key, value] of Object.entries(MESSAGES.ar)) {
      for (const match of value.matchAll(/-\d/g)) {
        const before = value.slice(0, match.index);
        expect(before.endsWith('\u2066'), key).toBe(true);
      }
    }
  });

  it('has a title for every screen S01-S20', () => {
    for (const id of SCREEN_IDS) {
      expect(MESSAGES.en[`screen.${id}`]).toBeTruthy();
    }
  });
});

describe('user-facing text', () => {
  it('shows no screen or backlog id, in either language', () => {
    for (const catalog of [MESSAGES.en, MESSAGES.ar]) {
      for (const [key, text] of Object.entries(catalog)) {
        if (!key.startsWith('screen.')) expect(text, key).not.toMatch(/\bS\d\d\b|\bEP-\d+/);
      }
    }
  });
});

describe('translate', () => {
  it('fills placeholders', () => {
    expect(translate('en', 'home.greeting', { name: 'Sara' })).toBe('Hello, Sara');
    expect(translate('ar', 'home.greeting', { name: 'Sara' })).toContain('Sara');
  });

  it('shows a neutral label for a key built from a value it does not know (ADR-018)', () => {
    const fromStoredValue = 'walletType.typeFromTheFuture' as MessageKey;
    expect(translate('en', fromStoredValue)).toBe('From a newer version');
    expect(translate('ar', fromStoredValue)).toBe('من إصدار أحدث');
  });

  it('leaves unknown placeholders as written', () => {
    expect(translate('en', 'placeholder.body')).toContain('{item}');
  });
});

describe('category icon and color choices (EP-015)', () => {
  it('names every choice in both languages, with no duplicates', async () => {
    const { CATEGORY_COLORS, CATEGORY_ICONS, categoryStyleLabel } = await import('../src/index.ts');
    const values = [...CATEGORY_ICONS, ...CATEGORY_COLORS].map((c) => c.value);
    expect(new Set(values).size).toBe(values.length);
    for (const choice of [...CATEGORY_ICONS, ...CATEGORY_COLORS]) {
      expect(translate('en', choice.labelKey)).not.toBe('');
      expect(translate('ar', choice.labelKey)).not.toBe(translate('en', choice.labelKey));
    }
    expect(categoryStyleLabel('#1565C0')).toBe('color.blue');
    expect(categoryStyleLabel('unknown')).toBeNull();
    const { categoryIconOf } = await import('../src/index.ts');
    expect(categoryIconOf('☕')).toBe('☕');
    expect(categoryIconOf('basket')).toBeNull(); // built-in icon name, not shown as text
    expect(categoryIconOf(null)).toBeNull();
  });
});
