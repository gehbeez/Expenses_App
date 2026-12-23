import * as application from '@expense-planner/application';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { StatisticsScreen } from '../src/statistics/StatisticsScreen.tsx';
import { renderIn } from './helpers.tsx';
import { resetParams } from './routeParams.ts';

jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  statisticsView: jest.fn(),
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const route = jest.requireActual<typeof import('./routeParams.ts')>('./routeParams.ts');
  return {
    useRouter: () => ({ push: mockPush, setParams: route.setParams }),
    useLocalSearchParams: route.useLocalSearchParams,
  };
});
const mocked = jest.mocked(application);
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

const view: application.StatisticsView = {
  currencies: ['SAR'],
  unreadable: 0,
  wallets: [{ id: 'w1', name: 'Cash (SAR)' }],
  categories: [{ id: 'c1', name: 'Food' }],
  tags: [],
  events: [],
  categoryNames: { c1: 'Food' },
  stats: {
    currency: 'SAR',
    period: { from: '2026-11-01', to: '2026-11-30' },
    coverage: { from: '2026-11-04', to: '2026-11-04' },
    incomeMinor: 40000,
    grossIncomeMinor: 40000,
    incomeReturnsMinor: 0,
    expenseMinor: 5000,
    grossExpenseMinor: 5000,
    refundsMinor: 0,
    netMinor: 35000,
    income: [],
    expense: [
      { categoryId: 'c1', currency: 'SAR', directMinor: 5000, totalMinor: 5000, subcategories: [] },
    ],
    daily: { incomeMinor: 40000, expenseMinor: 5000 },
    monthly: { incomeMinor: 1200000, expenseMinor: 150000 },
    buckets: [{ from: '2026-11-04', to: '2026-11-04', incomeMinor: 40000, expenseMinor: 5000 }],
  },
};

async function renderScreen(language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <StatisticsScreen />
      </AppContext>
    </QueryClientProvider>,
  );
}

describe('S10 statistics (EP-014)', () => {
  it('shows totals, averages and rankings; a category opens filtered history', async () => {
    mocked.statisticsView.mockResolvedValue(view);
    await renderScreen();
    expect(await screen.findByText('Expenses by category')).toBeTruthy();
    expect(screen.getByTestId('avg-daily')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ranking-expense-Food'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/transactions',
      params: {
        from: '2026-11-01',
        to: '2026-11-30',
        type: 'expense',
        category: 'c1',
        currency: 'SAR',
      },
    });
  });

  it('shows the amount on the main category itself, so the breakdown adds up (EP-080)', async () => {
    const expense = [
      {
        categoryId: 'c1',
        currency: 'SAR' as const,
        directMinor: 2000,
        totalMinor: 5000,
        subcategories: [{ categoryId: 'c2', totalMinor: 3000 }],
      },
    ];
    mocked.statisticsView.mockResolvedValue({
      ...view,
      categoryNames: { c1: 'Food', c2: 'Coffee' },
      stats: { ...view.stats!, expense },
    });
    await renderScreen();
    expect(await screen.findByText('Food (directly)')).toBeTruthy();
    expect(screen.getByText('Coffee')).toBeTruthy();
  });

  it('passes filters and grouping to the use case', async () => {
    mocked.statisticsView.mockResolvedValue(view);
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('stats-unit-month'));
    await fireEvent.press(screen.getByTestId('stats-filters'));
    await fireEvent.press(screen.getByTestId('stats-wallet-w1'));
    await waitFor(() =>
      expect(mocked.statisticsView).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), {
        range: { kind: 'thisMonth' },
        currency: null,
        walletIds: ['w1'],
        categoryIds: [],
        unit: 'month',
      }),
    );
  });

  it('works in Arabic', async () => {
    mocked.statisticsView.mockResolvedValue({ ...view, stats: null });
    await renderScreen('ar');
    expect(await screen.findByText('أضف محفظة لعرض الإحصاءات.')).toBeTruthy();
  });
});
