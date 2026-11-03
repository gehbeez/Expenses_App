import type { Language } from '@expense-planner/ui';
import { render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { DirectionHost } from '../src/language/direction.ts';
import { LanguageProvider } from '../src/language/LanguageProvider.tsx';

export const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

/** Records native direction calls instead of touching I18nManager or reloading. */
export function fakeHost(rtl: boolean) {
  const calls: string[] = [];
  const host: DirectionHost = {
    isRTL: () => rtl,
    setRTL: (value: boolean) => void calls.push(`setRTL:${String(value)}`),
    restart: () => {
      calls.push('restart');
      return Promise.resolve();
    },
  };
  return { host, calls };
}

/** Renders a component in `language` without the app state. */
export async function renderIn(
  language: Language,
  element: React.ReactElement,
  setLanguage: (language: Language) => void = () => undefined,
) {
  return render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <LanguageProvider language={language} setLanguage={setLanguage}>
        {element}
      </LanguageProvider>
    </SafeAreaProvider>,
  );
}
