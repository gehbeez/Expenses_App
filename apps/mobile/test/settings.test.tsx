import * as application from '@expense-planner/application';
import type { ExchangeRate } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { RatesScreen } from '../src/settings/RatesScreen.tsx';
import { SettingsScreen } from '../src/settings/SettingsScreen.tsx';
import { WalletsScreen } from '../src/wallets/WalletsScreen.tsx';
import { renderIn } from './helpers.tsx';

// Screens only: the use cases run against real repositories in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  settingsView: jest.fn(),
  ratesView: jest.fn(),
  changeReportSetting: jest.fn(),
  changeBaseCurrency: jest.fn(),
  saveExchangeRate: jest.fn(),
  deleteExchangeRate: jest.fn(),
  walletOverview: jest.fn(),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { baseCurrency: 'SAR' } as never, session: {} as never },
  },
  deps: {} as never,
  createProfile: jest.fn(),
  createWallet: jest.fn(),
  finishOnboarding: jest.fn(),
  theme: 'system',
  setTheme: jest.fn(),
  profileChanged: jest.fn(),
  resetApp: jest.fn(() => Promise.resolve()),
};

function renderScreen(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>{element}</AppContext>
    </QueryClientProvider>,
  );
}

const rate = (over: Partial<ExchangeRate> = {}): ExchangeRate => ({
  id: 'r1',
  ownerId: 'p',
  createdAt: '2026-11-03T09:00:00.000Z',
  updatedAt: '2026-11-03T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  currency: 'USD',
  quoteCurrency: 'SAR',
  rate: '3.75',
  setOn: '2026-11-03',
  source: 'manual',
  ...over,
});

const ratesOf = (rates: ExchangeRate[]): application.RatesView => ({
  baseCurrency: 'SAR',
  rates,
  otherRates: [],
  missing: [],
  choices: ['USD', 'EUR'],
});

beforeEach(() => {
  mocked.settingsView.mockResolvedValue({
    locale: 'en',
    baseCurrency: 'SAR',
    includeBalanceExcluded: true,
    approachingPercent: 80,
    weekStart: 0,
  });
  mocked.ratesView.mockResolvedValue(ratesOf([rate()]));
  mocked.changeReportSetting.mockResolvedValue();
});

describe('S16 settings (EP-024)', () => {
  it('shows each section, and saves report settings and the theme', async () => {
    await renderScreen(<SettingsScreen />);
    expect(await screen.findByText('Reports and budgets')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'English', checked: true })).toBeTruthy();
    expect(screen.getByText('Rates set: 1')).toBeTruthy();
    await fireEvent(screen.getByTestId('include-excluded'), 'valueChange', false);
    expect(mocked.changeReportSetting).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      includeBalanceExcluded: false,
    });
    await fireEvent.press(screen.getByTestId('approaching-60'));
    expect(mocked.changeReportSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      {
        approachingPercent: 60,
      },
    );
    await fireEvent.press(screen.getByTestId('week-start-1'));
    expect(mocked.changeReportSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      {
        weekStart: 1,
      },
    );
    await fireEvent.press(screen.getByTestId('theme-dark'));
    expect(value.setTheme).toHaveBeenCalledWith('dark');
    await fireEvent.press(screen.getByTestId('settings-rates'));
    expect(mockPush).toHaveBeenCalledWith('/more/rates');
  });

  it('erases only after the checkbox and Erase', async () => {
    await renderScreen(<SettingsScreen />);
    await fireEvent.press(await screen.findByTestId('settings-reset'));
    await fireEvent.press(screen.getByTestId('reset-erase'));
    expect(value.resetApp).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('reset-understand-understood'));
    await fireEvent.press(screen.getByTestId('reset-erase'));
    expect(value.resetApp).toHaveBeenCalledTimes(1);
  });

  it('is translated in Arabic', async () => {
    await renderScreen(<SettingsScreen />, 'ar');
    expect(await screen.findByText('التقارير والميزانيات')).toBeTruthy();
    expect(screen.getByText('الأسعار المحددة: 1')).toBeTruthy();
  });
});

describe('exchange rates (EP-030)', () => {
  it('lists rates and saves a changed one with its version', async () => {
    mocked.saveExchangeRate.mockResolvedValue(rate({ rate: '3.8', version: 1 }));
    await renderScreen(<RatesScreen />);
    expect(await screen.findByText('1 USD = 3.75 SAR')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rate-edit-USD'));
    await fireEvent.changeText(screen.getByTestId('rate-value'), '3.8');
    await fireEvent.press(screen.getByTestId('rate-save'));
    await waitFor(() =>
      expect(mocked.saveExchangeRate).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { currency: 'USD', rate: '3.8' },
        0,
      ),
    );
  });

  it('shows the rate error from the use case', async () => {
    mocked.ratesView.mockResolvedValue(ratesOf([]));
    mocked.saveExchangeRate.mockRejectedValue(new application.RateError('rate', 'bad'));
    await renderScreen(<RatesScreen />);
    expect(await screen.findByText('No rates yet.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rate-save'));
    expect(
      await screen.findByText('Enter a rate above zero, with up to 6 decimal places.'),
    ).toBeTruthy();
  });
});

describe('S06 combined estimate (EP-030)', () => {
  const overview = (estimate: application.WalletOverview['estimate']) => ({
    active: [],
    archived: [],
    deleted: [],
    totals: [
      { currency: 'SAR' as const, totalMinor: 50000, owedMinor: null },
      { currency: 'USD' as const, totalMinor: 10000, owedMinor: null },
    ],
    estimate,
  });

  it('shows the estimate with the rate and its date', async () => {
    mocked.walletOverview.mockResolvedValue(
      overview({
        status: 'estimate',
        total: { currency: 'SAR', amountMinor: 87500 },
        rates: [{ currency: 'USD', rate: '3.75', setOn: '2026-11-03' }],
      }),
    );
    await renderScreen(<WalletsScreen />);
    expect(await screen.findByTestId('estimate')).toBeTruthy();
    expect(screen.getByText(/Estimate at your rates: .*875\.00/)).toBeTruthy();
    expect(screen.getByText(/USD: your rate of 3\.75 \(set Nov 3, 2026\)/)).toBeTruthy();
  });

  it('names the missing currencies and links to the rates', async () => {
    mocked.walletOverview.mockResolvedValue(overview({ status: 'missingRates', missing: ['USD'] }));
    await renderScreen(<WalletsScreen />);
    await fireEvent.press(await screen.findByTestId('estimate-missing'));
    expect(mockPush).toHaveBeenCalledWith('/more/rates');
  });
});
