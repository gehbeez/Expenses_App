import * as application from '@expense-planner/application';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { Field } from '../src/components/Field.tsx';
import { ScreenError } from '../src/components/ScreenError.tsx';
import { StatisticsScreen } from '../src/statistics/StatisticsScreen.tsx';
import { renderIn } from './helpers.tsx';
import { resetParams } from './routeParams.ts';

// EP-071: screen errors offer Retry, and errors are announced to TalkBack.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  statisticsView: jest.fn(),
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
jest.mock('expo-router', () => {
  const route = jest.requireActual<typeof import('./routeParams.ts')>('./routeParams.ts');
  return {
    useRouter: () => ({ push: jest.fn(), setParams: route.setParams }),
    useLocalSearchParams: route.useLocalSearchParams,
  };
});
const mocked = jest.mocked(application);
const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();
afterEach(() => {
  jest.clearAllMocks();
  resetParams();
});

const value: AppContextValue = {
  app: { status: 'ready', deviceId: 'd', active: { profile: {} as never, session: {} as never } },
  deps: {} as never,
  createProfile: jest.fn(),
  createWallet: jest.fn(),
  finishOnboarding: jest.fn(),
  theme: 'system',
  setTheme: jest.fn(),
  profileChanged: jest.fn(),
  resetApp: jest.fn(),
  restoreApp: jest.fn(),
  adoptedApp: jest.fn(),
};

describe('ScreenError (EP-071)', () => {
  for (const [language, message, retry] of [
    ['en', 'Something went wrong. Please try again.', 'Try again'],
    ['ar', 'حدث خطأ. حاول مرة أخرى.', 'حاول مرة أخرى'],
  ] as const) {
    it(`announces the message and retries, in ${language}`, async () => {
      const onRetry = jest.fn();
      await renderIn(language, <ScreenError message={message} onRetry={onRetry} />);
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(announce).toHaveBeenCalledWith(message);
      await fireEvent.press(screen.getByRole('button', { name: retry }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
  }

  it('reloads a screen whose data failed to load, and shows it once it loads', async () => {
    mocked.statisticsView.mockRejectedValueOnce(new Error('read failed')).mockResolvedValue({
      currencies: [],
      unreadable: 0,
      wallets: [],
      categories: [],
      tags: [],
      events: [],
      categoryNames: {},
      stats: null,
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    await renderIn(
      'en',
      <QueryClientProvider client={client}>
        <AppContext.Provider value={value}>
          <StatisticsScreen />
        </AppContext.Provider>
      </QueryClientProvider>,
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Add a wallet to see statistics.')).toBeTruthy();
    expect(screen.queryByTestId('screen-error')).toBeNull();
    expect(mocked.statisticsView).toHaveBeenCalledTimes(2);
  });
});

describe('Field errors (EP-071)', () => {
  it('announces an error when it appears, not before', async () => {
    const props = { label: 'Amount', value: '', onChangeText: () => undefined };
    const view = await renderIn('en', <Field {...props} />);
    expect(announce).not.toHaveBeenCalled();
    await view.rerender(<Field {...props} error="Enter an amount above zero." />);
    expect(announce).toHaveBeenCalledWith('Enter an amount above zero.');
  });
});
