'use client';

import {
  DEFAULT_LANGUAGE,
  directionOf,
  translate,
  type Direction,
  type Language,
  type MessageKey,
} from '@expense-planner/ui';
import { createContext, useContext, useEffect, useMemo } from 'react';

interface LanguageContextValue {
  language: Language;
  direction: Direction;
  t: (key: MessageKey, params?: Readonly<Record<string, string>>) => string;
  setLanguage: (language: Language) => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

/**
 * Shows the app in the chosen language. `language` is null until the saved choice is read;
 * until then <html> keeps what the preload script set, so a saved Arabic choice does not
 * flash LTR (ADR-013). Saving is the app state's job (changeLanguage use case).
 */
export function LanguageProvider({
  language,
  setLanguage,
  children,
}: {
  language: Language | null;
  setLanguage: (language: Language) => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (language === null) return;
    const root = document.documentElement;
    root.lang = language;
    root.dir = directionOf(language);
  }, [language]);

  const value = useMemo<LanguageContextValue>(() => {
    const shown = language ?? DEFAULT_LANGUAGE;
    return {
      language: shown,
      direction: directionOf(shown),
      t: (key, params) => translate(shown, key, params),
      setLanguage,
    };
  }, [language, setLanguage]);

  return (
    <LanguageContext value={value}>
      {/* The one page title, in the current language. React keeps it in <head> on every
          screen; prefetched route data may come without a title (EP-010). */}
      <title>{translate(value.language, 'app.name')}</title>
      {children}
    </LanguageContext>
  );
}

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider');
  return value;
}
