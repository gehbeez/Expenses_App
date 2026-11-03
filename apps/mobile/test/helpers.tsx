import type { Language, LanguagePreferenceStore } from '@expense-planner/ui';
import { render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LanguageProvider, type DirectionHost } from '../src/language/LanguageProvider.tsx';

export function memoryStore(initial: Language | null) {
  let value = initial;
  const saved: Language[] = [];
  const store: LanguagePreferenceStore = {
    load: () => Promise.resolve(value),
    save: (language) => {
      value = language;
      saved.push(language);
      return Promise.resolve();
    },
  };
  return { store, saved };
}

/** Records native direction calls instead of touching I18nManager or reloading. */
export function fakeHost(rtl: boolean) {
  const calls: string[] = [];
  const host: DirectionHost = {
    isRTL: () => rtl,
    setRTL: (value) => void calls.push(`setRTL:${value}`),
    restart: () => {
      calls.push('restart');
      return Promise.resolve();
    },
  };
  return { host, calls };
}

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

/** Renders inside a LanguageProvider whose native direction already matches the language. */
export async function renderIn(language: Language, element: React.ReactElement) {
  const { store, saved } = memoryStore(language);
  const { host, calls } = fakeHost(language === 'ar');
  const result = await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <LanguageProvider store={store} host={host}>
        {element}
      </LanguageProvider>
    </SafeAreaProvider>,
  );
  return { ...result, saved, calls };
}
