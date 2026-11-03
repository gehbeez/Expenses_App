'use client';

import {
  DEFAULT_LANGUAGE,
  directionOf,
  planLanguageChange,
  translate,
  type Direction,
  type Language,
  type MessageKey,
} from '@expense-planner/ui';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { webLanguageStore } from './webLanguageStore.ts';

interface LanguageContextValue {
  language: Language;
  direction: Direction;
  t: (key: MessageKey, params?: Readonly<Record<string, string>>) => string;
  setLanguage: (language: Language) => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(DEFAULT_LANGUAGE);
  // Until the saved choice is read, <html> keeps what the preload script set; writing the
  // default first would flash LTR for a saved Arabic choice (ADR-013).
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void webLanguageStore.load().then((saved) => {
      if (!active) return;
      if (saved) setLanguageState(saved);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const root = document.documentElement;
    root.lang = language;
    root.dir = directionOf(language);
  }, [language, loaded]);

  const setLanguage = useCallback(
    (next: Language) => {
      // ADR-013: the web never reloads; save first, then apply in place.
      if (planLanguageChange(language, next, 'web') === 'none') return;
      void webLanguageStore.save(next).then(() => setLanguageState(next));
    },
    [language],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      direction: directionOf(language),
      t: (key, params) => translate(language, key, params),
      setLanguage,
    }),
    [language, setLanguage],
  );

  return <LanguageContext value={value}>{children}</LanguageContext>;
}

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider');
  return value;
}
