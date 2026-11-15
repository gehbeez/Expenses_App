import * as application from '@expense-planner/application';
import { MORE_ITEMS, TABS } from '@expense-planner/ui';
import { fireEvent, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppContext } from '../src/app-state/AppProvider.tsx';
import { HomeScreen } from '../src/components/HomeScreen.tsx';
import { MoreHub } from '../src/components/MoreHub.tsx';
import { PlaceholderScreen } from '../src/components/PlaceholderScreen.tsx';
import { renderIn } from './helpers.tsx';

// Link needs a router; the hub only needs it to render its child.
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  dashboard: jest.fn(),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  ...jest.requireActual<object>('expo-router'),
  useRouter: () => ({ push: mockPush }),
}));
const mockedDashboard = jest.mocked(application.dashboard);

const EMPTY_DATA: application.AnalyticsData = {
  period: null,
  debtTotals: [],
  wallets: [],
  dayTotals: [],
  transactions: [],
  refunds: [],
  budgets: [],
  categories: [],
  unreadable: 0,
  settings: application.DEFAULT_REPORT_SETTINGS,
};

/** The widgets the real registry computes from a summary (EP-050). */
function withWidgets(view: Omit<application.DashboardView, 'widgets'>): application.DashboardView {
  const summary = view.summary;
  return {
    ...view,
    widgets: summary
      ? application.computeWidgets(application.dashboardWidgets('main'), {
          currency: summary.currency,
          summary,
          data: EMPTY_DATA,
          month: EMPTY_DATA,
        })
      : [],
  };
}

const checklistView: application.DashboardView = {
  widgets: [],
  currencies: [],
  unreadable: 0,
  summary: null,
  categoryNames: {},
  checklist: {
    visible: true,
    steps: [
      { id: 'wallet', done: true, optional: false },
      { id: 'expense', done: false, optional: false },
      { id: 'budget', done: false, optional: true },
    ],
  },
};

describe('placeholder screens (S01-S20 traceability)', () => {
  for (const tab of TABS.filter((t) => t.screen)) {
    it(`${tab.screen} keeps its test ID and shows users no screen or backlog id`, async () => {
      if (!tab.screen) return;
      await renderIn('en', <PlaceholderScreen screen={tab.screen} />);
      expect(await screen.findByTestId(`screen-${tab.screen}`)).toBeTruthy();
      expect(screen.queryByText(tab.screen)).toBeNull();
      expect(screen.getByText('This screen is not available yet.')).toBeTruthy();
      expect(screen.queryByText(/EP-\d+/)).toBeNull();
      expect(screen.getByRole('header')).toBeTruthy();
    });
  }
});

describe('Home (S02)', () => {
  it('shows tiles and categories; a category opens history filtered to the period', async () => {
    mockedDashboard.mockResolvedValue(
      withWidgets({
        currencies: ['SAR'],
        unreadable: 0,
        categoryNames: { c1: 'Food & dining', c2: 'Coffee shops' },
        checklist: { visible: false, steps: [] },
        summary: {
          currency: 'SAR',
          period: { from: '2026-11-01', to: '2026-11-30' },
          openingMinor: 0,
          closingMinor: 94000,
          incomeMinor: 300000,
          expenseMinor: 6000,
          grossExpenseMinor: 6000,
          refundsMinor: 0,
          priorities: [{ priority: 'essential', totalMinor: 4000 }],
          expenseCategories: [
            {
              categoryId: 'c1',
              currency: 'SAR',
              directMinor: 800,
              totalMinor: 2000,
              subcategories: [{ categoryId: 'c2', totalMinor: 1200 }],
            },
          ],
          buckets: [
            { from: '2026-11-04', to: '2026-11-04', incomeMinor: 300000, expenseMinor: 6000 },
          ],
        },
      }),
    );
    const value = {
      app: {
        status: 'ready' as const,
        deviceId: 'd',
        active: {
          profile: {} as never,
          session: { profileId: 'p', profiles: { get: () => Promise.resolve(null) } } as never,
        },
      },
      deps: {} as never,
      createProfile: jest.fn(),
      createWallet: jest.fn(),
      finishOnboarding: jest.fn(),
      theme: 'system' as const,
      setTheme: jest.fn(),
      profileChanged: jest.fn(),
      resetApp: jest.fn(),
      restoreApp: jest.fn(),
      adoptedApp: jest.fn(),
    };
    await renderIn(
      'en',
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}
      >
        <AppContext value={value}>
          <HomeScreen />
        </AppContext>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Total income')).toBeTruthy();
    expect(screen.getByText('Nov 1, 2026 – Nov 30, 2026')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-category-Food & dining'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/more/transactions',
      params: {
        from: '2026-11-01',
        to: '2026-11-30',
        type: 'expense',
        category: 'c1',
        currency: 'SAR',
      },
    });
  });

  it('greets the profile by name and shows the Getting started checklist', async () => {
    mockedDashboard.mockResolvedValue(checklistView);
    const value = {
      app: {
        status: 'ready' as const,
        deviceId: 'd',
        active: {
          profile: {} as never,
          session: {
            profileId: 'p',
            profiles: { get: () => Promise.resolve({ name: 'Sara' }) },
          } as never,
        },
      },
      deps: {} as never,
      createProfile: jest.fn(),
      createWallet: jest.fn(),
      finishOnboarding: jest.fn(),
      theme: 'system' as const,
      setTheme: jest.fn(),
      profileChanged: jest.fn(),
      resetApp: jest.fn(),
      restoreApp: jest.fn(),
      adoptedApp: jest.fn(),
    };
    await renderIn(
      'ar',
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}
      >
        <AppContext value={value}>
          <HomeScreen />
        </AppContext>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('مرحبًا، Sara')).toBeTruthy();
    expect(await screen.findByText('لنبدأ')).toBeTruthy();
    expect(screen.getByText('✓ تم')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('step-expense'));
    expect(mockPush).toHaveBeenCalledWith('/add');
    expect(screen.getByTestId('screen-S02')).toBeTruthy();
  });
});

describe('More hub', () => {
  it('lists every More destination by name, with no screen ID; language moved to S16', async () => {
    await renderIn('en', <MoreHub />);
    expect(await screen.findByRole('header', { name: 'More' })).toBeTruthy();
    for (const item of MORE_ITEMS) {
      expect(screen.getByTestId(`more-${item.screen}`)).toBeTruthy();
      expect(screen.queryByText(item.screen)).toBeNull();
    }
    expect(screen.getByText('Statistics')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'English' })).toBeNull();
  });

  it('is translated in Arabic', async () => {
    await renderIn('ar', <MoreHub />);
    expect(await screen.findByRole('header', { name: 'المزيد' })).toBeTruthy();
    expect(screen.getByText('الإعدادات')).toBeTruthy();
  });
});
