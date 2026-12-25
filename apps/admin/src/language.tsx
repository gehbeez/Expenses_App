'use client';
// English and Arabic (ADR-013), from the shared message catalog (packages/ui). The choice is kept
// in this browser only.
import {
  DEFAULT_LANGUAGE,
  directionOf,
  formatDateTime,
  parseLanguage,
  translate,
  type Language,
  type MessageKey,
} from '@expense-planner/ui';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const KEY = 'ep-admin-language';

interface LanguageValue {
  language: Language;
  t: (key: MessageKey, params?: Readonly<Record<string, string>>) => string;
  /** A time in the browser's zone, or "Never". */
  when: (instant: string | null) => string;
  toggle: () => void;
}

const Context = createContext<LanguageValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguage] = useState<Language>(DEFAULT_LANGUAGE);
  useEffect(() => {
    const saved = parseLanguage(window.localStorage.getItem(KEY));
    if (saved) setLanguage(saved);
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = directionOf(language);
  }, [language]);
  const toggle = useCallback(() => {
    setLanguage((current) => {
      const next: Language = current === 'en' ? 'ar' : 'en';
      window.localStorage.setItem(KEY, next);
      return next;
    });
  }, []);
  const value = useMemo<LanguageValue>(() => {
    const t = (key: MessageKey, params?: Readonly<Record<string, string>>) =>
      translate(language, key, params);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return {
      language,
      t,
      when: (instant) =>
        instant === null ? t('admin.never') : formatDateTime(instant, zone, language),
      toggle,
    };
  }, [language, toggle]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLanguage(): LanguageValue {
  const value = useContext(Context);
  if (!value) throw new Error('useLanguage outside LanguageProvider');
  return value;
}
