import * as application from '@expense-planner/application';
import { EMPTY_HISTORY_FILTER } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { AssetOverviewScreen } from '../src/assets/AssetOverviewScreen.tsx';
import { renderIn } from './helpers.tsx';
import { resetParams } from './routeParams.ts';

// EP-059: S23 Assets dashboard on Android. The figures are tested in packages/application
// (assetDashboard.test.ts); here, what shows and where each figure leads.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  assetDashboard: jest.fn(),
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

function renderWith(language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <AssetOverviewScreen />
      </AppContext>
    </QueryClientProvider>,
  );
}

const drill = { ...EMPTY_HISTORY_FILTER, types: ['expense' as const], assetIds: ['a1'] };

const data = (changes: Partial<application.AssetDashboard> = {}): application.AssetDashboard => ({
  today: '2026-12-20',
  query: {
    range: { kind: 'thisMonth' },
    period: { from: '2026-12-01', to: '2026-12-31' },
    currency: 'SAR',
    asOf: '2026-12-20',
  },
  currencies: ['SAR'],
  unreadable: 0,
  held: {
    count: 2,
    shareMinor: 73000,
    valueMinor: 90000,
    costMinor: 34000,
    unrealizedGainMinor: 34000,
    unknownCostCount: 1,
  },
  byKind: [
    { kind: 'land', count: 1, shareMinor: 68000, valueMinor: 80000 },
    { kind: 'other', count: 1, shareMinor: 5000, valueMinor: 10000 },
  ],
  assets: [
    {
      assetId: 'a1',
      name: 'Land',
      kind: 'land',
      basisPoints: 8500,
      shareMinor: 68000,
      valueMinor: 80000,
      valuedOn: '2026-12-01',
      valuedBy: 'acquisition',
      costMinor: 34000,
      unrealizedGainMinor: 34000,
    },
    {
      assetId: 'a2',
      name: 'Boat',
      kind: 'other',
      basisPoints: 5000,
      shareMinor: 5000,
      valueMinor: 10000,
      valuedOn: '2026-12-10',
      valuedBy: 'valuation',
      costMinor: null,
      unrealizedGainMinor: null,
    },
  ],
  operating: {
    income: { grossMinor: 0, backMinor: 0, netMinor: 0 },
    expenses: { grossMinor: 4000, backMinor: 1000, netMinor: 3000 },
    netMinor: -3000,
  },
  sales: {
    gainMinor: 12000,
    unknownCostCount: 0,
    lines: [
      {
        key: 'part:s1',
        assetId: 'a1',
        name: 'Land',
        date: '2026-12-05',
        kind: 'part',
        proceedsMinor: 18000,
        costMinor: 6000,
        gainMinor: 12000,
      },
    ],
  },
  upcoming: {
    rows: [
      {
        key: 'r1:2026-12-28',
        ruleId: 'r1',
        assetId: 'a1',
        assetName: 'Land',
        title: 'Service charge',
        date: '2026-12-28',
        amountMinor: 2500,
      },
    ],
    totalMinor: 2500,
  },
  drill: { income: { ...drill, types: ['income'] }, expenses: drill },
  ...changes,
});

describe('EP-059: S23 on Android', () => {
  it.each(['en', 'ar'] as const)(
    'shows your value first, the rest apart, and "Cost basis unavailable" (%s)',
    async (language) => {
      mocked.assetDashboard.mockResolvedValue(data());
      await renderWith(language);
      expect(await screen.findByTestId('asset-dash-share')).toBeTruthy();
      expect(screen.getByTestId('asset-dash-value')).toBeTruthy();
      expect(screen.getByTestId('asset-dash-cost')).toBeTruthy();
      expect(screen.getByTestId('asset-dash-unrealized')).toBeTruthy();
      expect(screen.getByTestId('asset-dash-unknown-cost')).toBeTruthy();
      expect(screen.getByTestId('asset-dash-realized')).toBeTruthy();
      expect(screen.getByTestId('asset-dash-refunds')).toBeTruthy();
      expect(screen.getByTestId('asset-dash-kind-land')).toBeTruthy();
      expect(screen.getAllByTestId('asset-dash-upcoming-row')).toHaveLength(1);
      // Boat's cost is unknown: no gain, only the label.
      expect(screen.getByTestId('asset-dash-row-gain-Boat').props.children).toBeTruthy();
      expect(screen.getByTestId('asset-dash-row-Land')).toBeTruthy();
    },
  );

  it('opens S03 filtered by asset from the costs figure, and the asset from its row', async () => {
    mocked.assetDashboard.mockResolvedValue(data());
    await renderWith();
    await fireEvent.press(await screen.findByTestId('asset-dash-costs-link'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/transactions',
      params: application.historyFilterToParams(drill),
    });
    expect(application.historyFilterToParams(drill).asset).toBe('a1');
    await fireEvent.press(screen.getByTestId('asset-dash-open-Boat'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/asset', params: { id: 'a2' } });
  });

  it('shows one action while there is no asset', async () => {
    mocked.assetDashboard.mockResolvedValue(null);
    await renderWith();
    expect(await screen.findByTestId('asset-dash-empty')).toBeTruthy();
    expect(screen.getAllByTestId('asset-dash-add')).toHaveLength(1);
  });
});
