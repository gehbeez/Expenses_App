import {
  DEFAULT_LANGUAGE,
  directionOf,
  planLanguageChange,
  translate,
  type Direction,
  type Language,
  type LanguagePreferenceStore,
  type MessageKey,
} from '@expense-planner/ui';
import { reloadAppAsync } from 'expo';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Alert, I18nManager } from 'react-native';

/** Applies a layout direction natively; it takes effect after the app restarts. */
export interface DirectionHost {
  isRTL(): boolean;
  setRTL(rtl: boolean): void;
  restart(reason: string): Promise<void>;
}

export const nativeDirectionHost: DirectionHost = {
  isRTL: () => I18nManager.isRTL,
  setRTL(rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
  },
  restart: (reason) => reloadAppAsync(reason),
};

interface LanguageContextValue {
  language: Language;
  direction: Direction;
  t: (key: MessageKey, params?: Readonly<Record<string, string>>) => string;
  setLanguage: (language: Language) => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

/**
 * Loads the saved language before rendering (so the first frame is in the right language)
 * and keeps the native direction in line with it. A direction change needs a restart
 * (ADR-013): the user confirms, the choice is saved, then the app reloads.
 */
export function LanguageProvider({
  store,
  host = nativeDirectionHost,
  children,
}: {
  store: LanguagePreferenceStore;
  host?: DirectionHost;
  children: React.ReactNode;
}) {
  const [language, setLanguageState] = useState<Language | null>(null);

  useEffect(() => {
    let active = true;
    void store
      .load()
      .catch(() => null)
      .then((saved) => {
        if (!active) return;
        const next = saved ?? DEFAULT_LANGUAGE;
        const rtl = directionOf(next) === 'rtl';
        if (host.isRTL() !== rtl) {
          // Saved choice and native direction disagree (first run, or reset): fix and restart.
          host.setRTL(rtl);
          void host.restart('language direction');
          return;
        }
        setLanguageState(next);
      });
    return () => {
      active = false;
    };
  }, [store, host]);

  const setLanguage = useCallback(
    (next: Language) => {
      if (!language) return;
      const change = planLanguageChange(language, next, 'native');
      if (change === 'none') return;
      const apply = async () => {
        await store.save(next);
        if (change === 'reload') {
          host.setRTL(directionOf(next) === 'rtl');
          await host.restart('language change');
        } else {
          setLanguageState(next);
        }
      };
      if (change === 'apply') {
        void apply();
        return;
      }
      Alert.alert(
        translate(language, 'language.title'),
        translate(language, 'language.reloadNotice'),
        [
          { text: translate(language, 'common.cancel'), style: 'cancel' },
          { text: translate(language, 'language.restart'), onPress: () => void apply() },
        ],
      );
    },
    [language, store, host],
  );

  const value = useMemo<LanguageContextValue | null>(
    () =>
      language && {
        language,
        direction: directionOf(language),
        t: (key, params) => translate(language, key, params),
        setLanguage,
      },
    [language, setLanguage],
  );

  // Nothing to show until the language is known; the native splash stays up meanwhile.
  if (!value) return null;
  return <LanguageContext value={value}>{children}</LanguageContext>;
}

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider');
  return value;
}
