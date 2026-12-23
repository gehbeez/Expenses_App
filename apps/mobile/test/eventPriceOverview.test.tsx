import * as application from '@expense-planner/application';
import { EMPTY_HISTORY_FILTER } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { EventOverviewScreen } from '../src/events/EventOverviewScreen.tsx';
import { PriceOverviewScreen } from '../src/merchants/PriceOverviewScreen.tsx';
import { renderIn } from './helpers.tsx';
import { resetParams } from './routeParams.ts';

// EP-061 (S25) and EP-062 (S26) on Android. The figures are tested in packages/application
// (eventsPriceDashboards.test.ts); here, what shows and where it leads.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  eventsDashboard: jest.fn(),
  priceDashboard: jest.fn(),
  historyFilterOptions: jest.fn(),
  categoryOverview: jest.fn(),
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

const lastPush = (): unknown => (mockPush.mock.lastCall as unknown[] | undefined)?.[0];

const EV = 'e1000000-0000-4000-8000-000000000001';
const CAT = 'c1000000-0000-4000-8000-000000000001';
const ALI = 'a1000000-0000-4000-8000-000000000001';

const events = (): application.EventsDashboard => ({
  today: '2026-12-23',
  period: null,
  currencies: ['SAR'],
  currency: 'SAR',
  rows: [
    {
      event: {
        id: EV,
        name: 'Trip',
        startDate: '2026-11-01',
        endDate: '2026-11-10',
        archivedAt: null,
      } as never,
      timing: 'past',
      archived: false,
      flow: { grossMinor: 40000, refundsMinor: 5000, netMinor: 35000 },
      incomeMinor: 0,
      budget: {
        currency: 'SAR',
        limitMinor: 50000,
        spentMinor: 35000,
        leftMinor: 15000,
        utilizationBp: 7000,
      },
      topCategories: [{ categoryId: CAT, netMinor: 35000, shareBp: 10000 }],
    },
  ],
  total: { grossMinor: 40000, refundsMinor: 5000, netMinor: 35000 },
  incomeMinor: 0,
  byCategory: [{ categoryId: CAT, netMinor: 35000 }],
  byPerson: {
    currency: 'SAR',
    rows: [
      {
        personId: ALI,
        name: 'Ali',
        archived: false,
        isSelf: false,
        figures: { grossMinor: 15000, refundsMinor: 2500, netMinor: 12500 },
      },
    ],
    notAttributed: { grossMinor: 25000, refundsMinor: 2500, netMinor: 22500 },
    unallocated: { grossMinor: 0, refundsMinor: 0, netMinor: 0 },
    total: { grossMinor: 40000, refundsMinor: 5000, netMinor: 35000 },
  },
  drill: { ...EMPTY_HISTORY_FILTER, types: ['expense', 'refund'], eventIds: [EV] },
});

beforeEach(() => {
  mocked.historyFilterOptions.mockResolvedValue({
    wallets: [],
    categories: { expense: [{ id: CAT, name: 'Hotels' }], income: [] },
    people: [],
    tags: [],
    events: [],
  } as never);
  mocked.categoryOverview.mockResolvedValue({ expense: [], income: [] });
});

describe('S25 Events overview on Android (EP-061)', () => {
  it('shows the net, each event with its budget, categories and people, each opening S03', async () => {
    mocked.eventsDashboard.mockResolvedValue(events());
    await renderWith(<EventOverviewScreen />);
    expect(await screen.findByTestId('ev-dash-net')).toHaveTextContent(/350\.00/);
    expect(screen.getByTestId('ev-dash-gross')).toHaveTextContent(/400\.00/);
    expect(screen.getByTestId('ev-dash-refunds')).toHaveTextContent(/50\.00/);
    expect(screen.getByTestId('ev-dash-event-net')).toHaveTextContent(/350\.00/);
    expect(screen.getByTestId('event-left')).toHaveTextContent(/150\.00/);
    expect(await screen.findByText('Hotels')).toBeTruthy();
    expect(screen.getByTestId('ev-dash-person-Ali')).toHaveTextContent(/125\.00/);
    expect(screen.getByTestId('ev-dash-person-none')).toHaveTextContent(/225\.00/);
    await fireEvent.press(screen.getByTestId('ev-dash-person-Ali'));
    expect(lastPush()).toMatchObject({ pathname: '/transactions', params: { for: ALI } });
    await fireEvent.press(screen.getByTestId('ev-dash-event-records'));
    expect(lastPush()).toMatchObject({ pathname: '/transactions', params: { event: EV } });
  });

  it('shows an empty state leading to S29', async () => {
    mocked.eventsDashboard.mockResolvedValue(null);
    await renderWith(<EventOverviewScreen />, 'ar');
    expect(await screen.findByTestId('ev-dash-empty')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button'));
    expect(mockPush).toHaveBeenCalledWith('/more/events');
  });
});

const point = (merchant: string | null, perUnitMinor: number, date: string) => ({
  receiptId: `r-${date}`,
  date,
  merchantId: merchant === null ? null : `m-${merchant}`,
  merchantName: merchant,
  currency: 'SAR' as const,
  quantity: '1',
  unit: 'kg',
  totalMinor: perUnitMinor,
  perUnitMinor,
});

describe('S26 Price overview on Android (EP-062)', () => {
  it('shows the latest and lowest price and the cheapest merchant first', async () => {
    const a = point('Corner Shop', 3500, '2026-11-01');
    const b = point('Big Store', 3000, '2026-11-02');
    mocked.priceDashboard.mockResolvedValue({
      currencies: ['SAR'],
      currency: 'SAR',
      elsewhere: 0,
      rows: [
        {
          product: { id: 'p1', name: 'Rice' } as never,
          group: {
            currency: 'SAR',
            group: 'mass',
            displayUnit: 'kg',
            points: [a, b],
            lowest: b,
            latest: b,
            changeMinor: -500,
          },
          merchants: [
            { merchantId: b.merchantId, merchantName: 'Big Store', lowest: b, latest: b, count: 1 },
            {
              merchantId: a.merchantId,
              merchantName: 'Corner Shop',
              lowest: a,
              latest: a,
              count: 1,
            },
          ],
        },
      ],
    });
    await renderWith(<PriceOverviewScreen />);
    expect(await screen.findByTestId('price-dash-lowest')).toHaveTextContent(/30\.00/);
    expect(screen.getByTestId('price-dash-change')).toHaveTextContent(/5\.00/);
    const merchants = screen.getAllByTestId('price-dash-merchant-lowest');
    expect(merchants[0]).toHaveTextContent(/30\.00/);
    expect(merchants[1]).toHaveTextContent(/35\.00/);
    await fireEvent.press(screen.getByTestId('price-dash-merchant-Big Store'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/merchant',
      params: { id: 'm-Big Store' },
    });
  });

  it('shows an empty state leading to S32', async () => {
    mocked.priceDashboard.mockResolvedValue(null);
    await renderWith(<PriceOverviewScreen />);
    expect(await screen.findByTestId('price-dash-empty')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button'));
    expect(mockPush).toHaveBeenCalledWith('/more/products');
  });
});
