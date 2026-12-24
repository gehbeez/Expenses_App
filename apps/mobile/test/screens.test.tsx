import * as application from '@expense-planner/application';
import { MESSAGES, MORE_GROUPS, MORE_ITEMS, TABS } from '@expense-planner/ui';
import { fireEvent, screen, within } from '@testing-library/react-native';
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
  walletOverview: jest.fn(),
  transactionHistory: jest.fn(),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  ...jest.requireActual<object>('expo-router'),
  useRouter: () => ({ push: mockPush }),
}));
const mockedDashboard = jest.mocked(application.dashboard);
const mockedWallets = jest.mocked(application.walletOverview);
const mockedHistory = jest.mocked(application.transactionHistory);

const EMPTY_DATA: application.AnalyticsData = {
  period: null,
  incomeReturns: [],
  debtTotals: [],
  goals: [],
  wallets: [],
  dayTotals: [],
  transactions: [],
  refunds: [],
  budgets: [],
  categories: [],
  unreadable: 0,
  settings: application.DEFAULT_REPORT_SETTINGS,
  commitments: null,
};

/** EP-053: the default phone Home (no stored preferences). */
const PREFERENCES: application.HomePreferences = {
  formFactor: 'phone',
  sections: application.HOME_SECTIONS.map((id) => ({ id, visible: true })),
  defaultPeriod: 'month',
  defaultCurrency: null,
  version: null,
  stored: [],
  preferredDashboard: null,
};

/** The widgets the real registry computes from a summary (EP-050). */
function withWidgets(
  view: Omit<application.DashboardView, 'widgets' | 'period' | 'preferences'>,
): application.DashboardView {
  const summary = view.summary;
  return {
    ...view,
    period: { kind: 'month' },
    preferences: PREFERENCES,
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
  period: { kind: 'month' },
  preferences: PREFERENCES,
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
          grossIncomeMinor: 300000,
          incomeReturnsMinor: 0,
          expenseMinor: 6000,
          grossExpenseMinor: 6000,
          refundsMinor: 0,
          priorities: [{ priority: 'essential', totalMinor: 4000 }],
          incomeCategories: [],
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

  it('shows wallet cards, recent transactions and quick actions (PR 2C)', async () => {
    mockedDashboard.mockResolvedValue(
      withWidgets({
        currencies: ['SAR'],
        unreadable: 0,
        categoryNames: {},
        checklist: { visible: false, steps: [] },
        summary: {
          currency: 'SAR',
          period: { from: '2026-11-01', to: '2026-11-30' },
          openingMinor: 100000,
          closingMinor: 95000,
          incomeMinor: 0,
          grossIncomeMinor: 0,
          incomeReturnsMinor: 0,
          expenseMinor: 5000,
          grossExpenseMinor: 5000,
          refundsMinor: 0,
          priorities: [],
          incomeCategories: [],
          expenseCategories: [],
          buckets: [],
        },
      }),
    );
    const wallet = (id: string, name: string, type: string) => ({
      wallet: { id, name, type, currency: 'SAR' },
      balanceMinor: type === 'credit' ? -30000 : 95000,
    });
    mockedWallets.mockResolvedValue({
      active: [wallet('w1', 'Cash', 'cash'), wallet('w2', 'Card', 'credit')],
      archived: [],
      deleted: [],
      totals: [],
      estimate: null,
    } as never);
    mockedHistory.mockResolvedValue({
      items: [],
      next: null,
      reporting: {},
      rows: [
        {
          record: {
            type: 'transaction',
            transaction: {
              id: 't1',
              kind: 'expense',
              currency: 'SAR',
              amountMinor: 5000,
              categoryId: null,
              status: 'posted',
              occurredAt: '2026-11-04T09:00:00.000Z',
              occurredTz: 'Asia/Riyadh',
              note: null,
            },
          },
          ref: { type: 'transaction', id: 't1' },
          walletName: 'Cash',
          destinationName: null,
          categoryName: 'Groceries',
          isFee: false,
        },
      ],
    } as never);
    const value = {
      app: {
        status: 'ready' as const,
        deviceId: 'd',
        active: {
          profile: {} as never,
          session: {
            profileId: 'p',
            profiles: { get: () => Promise.resolve(null) },
            categories: { list: () => Promise.resolve([]) },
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
      'en',
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}
      >
        <AppContext value={value}>
          <HomeScreen />
        </AppContext>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('home-wallet-Cash')).toBeTruthy();
    expect(screen.getByText('Amount owed')).toBeTruthy();
    expect(screen.getByText('All wallets (2)')).toBeTruthy();
    expect(await screen.findByText('Groceries')).toBeTruthy();
    expect(mockedHistory).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ from: '2026-11-01', to: '2026-11-30', currencies: ['SAR'] }),
      null,
      5,
    );
    await fireEvent.press(screen.getByTestId('quick-expense'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/add', params: { type: 'expense' } });
    await fireEvent.press(screen.getByTestId('recent-row'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/transaction',
      params: { type: 'transaction', id: 't1' },
    });
  });

  it('follows the phone preferences and shows Coming up, which opens Upcoming (Batch 8)', async () => {
    const rows: application.CommitmentRow[] = [
      {
        key: 'debt:d1',
        kind: 'debt',
        date: '2026-11-02',
        title: 'Khalid',
        overdue: true,
        currency: 'SAR',
        amountMinor: 25000,
        type: null,
        direction: 'receivable',
        ruleId: null,
        occurrenceId: null,
        debtId: 'd1',
        crossCurrency: false,
      },
      {
        key: 'waiting:o1',
        kind: 'waiting',
        date: '2026-11-04',
        title: 'Internet',
        overdue: false,
        currency: 'SAR',
        amountMinor: 12000,
        type: 'expense',
        direction: null,
        ruleId: 'r1',
        occurrenceId: 'o1',
        debtId: null,
        crossCurrency: false,
      },
    ];
    const view = withWidgets({
      currencies: ['SAR'],
      unreadable: 0,
      categoryNames: {},
      checklist: { visible: false, steps: [] },
      summary: {
        currency: 'SAR',
        period: { from: '2026-11-01', to: '2026-11-30' },
        openingMinor: 0,
        closingMinor: 0,
        incomeMinor: 0,
        grossIncomeMinor: 0,
        incomeReturnsMinor: 0,
        expenseMinor: 0,
        grossExpenseMinor: 0,
        refundsMinor: 0,
        priorities: [],
        incomeCategories: [],
        expenseCategories: [],
        buckets: [],
      },
    });
    mockedDashboard.mockResolvedValue({
      ...view,
      widgets: [
        ...view.widgets,
        { id: 'commitments', data: { currency: 'SAR', today: '2026-11-04', rows, count: 2 } },
      ],
      preferences: {
        ...PREFERENCES,
        // Quick actions hidden: Home leaves them out (EP-053).
        sections: PREFERENCES.sections.map((s) =>
          s.id === 'quickActions' ? { ...s, visible: false } : s,
        ),
      },
    });
    mockedWallets.mockResolvedValue({
      active: [],
      archived: [],
      deleted: [],
      totals: [],
      estimate: null,
    } as never);
    mockedHistory.mockResolvedValue({ items: [], next: null, reporting: {}, rows: [] } as never);
    const value = {
      app: {
        status: 'ready' as const,
        deviceId: 'd',
        active: {
          profile: { baseCurrency: 'SAR' } as never,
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
    expect(await screen.findByTestId('widget-commitments')).toBeTruthy();
    expect(screen.getByText('Expected, not yet in your balance')).toBeTruthy();
    expect(screen.queryByTestId('quick-expense')).toBeNull();
    expect(mockedDashboard).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      null,
      null,
      {
        formFactor: 'phone',
      },
    );
    await fireEvent.press(screen.getByTestId('commitment-row-waiting'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/entry',
      params: { action: 'occurrence', id: 'o1' },
    });
    await fireEvent.press(screen.getByTestId('commitment-row-debt'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/debt', params: { id: 'd1' } });
    await fireEvent.press(screen.getByText('See all (2)'));
    const [seeAll] = mockPush.mock.lastCall as [unknown];
    expect(seeAll).toMatchObject({
      pathname: '/more/recurring',
      params: { tab: 'upcoming' },
    });
    await fireEvent.press(screen.getByTestId('customize-home'));
    expect(await screen.findByLabelText('Show Quick actions')).toBeTruthy();
    expect(screen.getByLabelText('Move Coming up up')).toBeTruthy();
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
    // F-19.11: each group has its heading, and holds its own rows.
    for (const group of MORE_GROUPS) {
      expect(screen.getByRole('header', { name: MESSAGES.en[group.titleKey] })).toBeTruthy();
      for (const item of group.items) {
        expect(
          within(screen.getByTestId(`more-group-${group.id}`)).getByTestId(`more-${item.screen}`),
        ).toBeTruthy();
      }
    }
  });

  it('is translated in Arabic', async () => {
    await renderIn('ar', <MoreHub />);
    expect(await screen.findByRole('header', { name: 'المزيد' })).toBeTruthy();
    expect(screen.getByText('الإعدادات')).toBeTruthy();
  });
});
