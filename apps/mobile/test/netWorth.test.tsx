import * as application from '@expense-planner/application';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { InvestmentOverviewScreen } from '../src/investments/InvestmentOverviewScreen.tsx';
import { NetWorthScreen } from '../src/networth/NetWorthScreen.tsx';
import { renderIn } from './helpers.tsx';
import { resetParams } from './routeParams.ts';

// EP-044 (S27) and EP-060 (S24) on Android. The figures are tested in packages/application
// (netWorth.test.ts, investmentDashboard.test.ts); here, what shows and where it leads.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  netWorthView: jest.fn(),
  investmentDashboard: jest.fn(),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const route = jest.requireActual<typeof import('./routeParams.ts')>('./routeParams.ts');
  return {
    useRouter: () => ({
      push: mockPush,
      replace: jest.fn(),
      back: jest.fn(),
      setParams: route.setParams,
    }),
    useLocalSearchParams: route.useLocalSearchParams,
  };
});

const mocked = jest.mocked(application);
afterEach(() => {
  jest.clearAllMocks();
  resetParams();
});

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { timeZone: 'Asia/Riyadh' } as never, session: {} as never },
  },
  deps: { ids: { newId: () => 'k' } } as never,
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

function renderWith(element: ReactElement, language: 'en' | 'ar' = 'en') {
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

const position = (currency: 'SAR' | 'USD', changes = {}) => ({
  currency,
  asOf: '2026-12-23',
  walletsMinor: 500000,
  investmentWalletsMinor: 0,
  creditInCreditMinor: 0,
  assetsMinor: 120000,
  goldMinor: 0,
  receivablesMinor: 0,
  creditOwedMinor: 0,
  payablesMinor: 100000,
  totalAssetsMinor: 620000,
  totalLiabilitiesMinor: 100000,
  netWorthMinor: 520000,
  missing: [],
  items: [],
  ...changes,
});

const netWorth = (changes: Partial<application.NetWorthView> = {}): application.NetWorthView => ({
  today: '2026-12-23',
  currencies: ['SAR'],
  currency: 'SAR',
  position: position('SAR'),
  positions: [position('SAR')],
  trend: [
    {
      asOf: '2026-11-30',
      netWorthMinor: 400000,
      totalAssetsMinor: 400000,
      totalLiabilitiesMinor: 0,
      missing: 0,
    },
    {
      asOf: '2026-12-23',
      netWorthMinor: 520000,
      totalAssetsMinor: 620000,
      totalLiabilitiesMinor: 100000,
      missing: 1,
    },
  ],
  estimate: { status: 'notNeeded' },
  assetsValuation: null,
  goldValuation: null,
  ...changes,
});

describe('S27 Net worth on Android (EP-044)', () => {
  it('shows net worth, what is owned and owed, and the trend with incomplete points marked', async () => {
    mocked.netWorthView.mockResolvedValue(netWorth());
    await renderWith(<NetWorthScreen />);
    expect(await screen.findByTestId('nw-net-worth')).toHaveTextContent(/5,200\.00/);
    expect(screen.getByTestId('nw-wallets')).toHaveTextContent(/5,000\.00/);
    expect(screen.getByTestId('nw-assets')).toHaveTextContent(/1,200\.00/);
    expect(screen.getByTestId('nw-payables')).toHaveTextContent(/1,000\.00/);
    // Lines with nothing in them are left out; the totals always show.
    expect(screen.queryByTestId('nw-gold')).toBeNull();
    expect(screen.getByTestId('nw-total-owe')).toHaveTextContent(/1,000\.00/);
    expect(screen.getByTestId('nw-trend-2026-12-23')).toHaveTextContent(
      /may be incomplete|incomplete/i,
    );
    // One currency: no choice and no combined estimate.
    expect(screen.queryByTestId('nw-currency')).toBeNull();
    expect(screen.queryByTestId('nw-estimate')).toBeNull();
  });

  it('never counts unpriced gold as zero: it says how many are not valued', async () => {
    mocked.netWorthView.mockResolvedValue(
      netWorth({
        position: position('SAR', { missing: [{ kind: 'gold', id: 'g', reason: 'noPrice' }] }),
      }),
    );
    await renderWith(<NetWorthScreen />);
    expect(await screen.findByTestId('nw-missing')).toBeTruthy();
  });

  it('chooses a currency, shown with the combined estimate, when there are several', async () => {
    mocked.netWorthView.mockResolvedValue(
      netWorth({ currencies: ['SAR', 'USD'], positions: [position('SAR'), position('USD')] }),
    );
    await renderWith(<NetWorthScreen />);
    expect(await screen.findByTestId('nw-estimate')).toBeTruthy();
    await fireEvent.press(screen.getByText('USD'));
    await waitFor(() =>
      expect(mocked.netWorthView).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), {
        currency: 'USD',
      }),
    );
  });

  it('shows an empty state with a way to wallets', async () => {
    mocked.netWorthView.mockResolvedValue(null);
    await renderWith(<NetWorthScreen />, 'ar');
    expect(await screen.findByTestId('nw-empty')).toBeTruthy();
  });
});

describe('S24 Investment overview on Android (EP-060)', () => {
  it('shows an empty state leading to S34 when nothing is invested', async () => {
    mocked.investmentDashboard.mockResolvedValue(null);
    await renderWith(<InvestmentOverviewScreen />);
    expect(await screen.findByTestId('inv-dash-empty')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /investments/i }));
    expect(mockPush).toHaveBeenCalledWith('/more/investments');
  });
});
