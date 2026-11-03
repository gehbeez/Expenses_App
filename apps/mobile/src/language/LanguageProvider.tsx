import {
  directionOf,
  translate,
  type Direction,
  type Language,
  type MessageKey,
} from '@expense-planner/ui';
import { createContext, useContext, useMemo } from 'react';

interface LanguageContextValue {
  language: Language;
  direction: Direction;
  t: (key: MessageKey, params?: Readonly<Record<string, string>>) => string;
  setLanguage: (language: Language) => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

/** Shows the app in `language`; saving and restarting are the app state's job (ADR-013). */
export function LanguageProvider({
  language,
  setLanguage,
  children,
}: {
  language: Language;
  setLanguage: (language: Language) => void;
  children: React.ReactNode;
}) {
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
