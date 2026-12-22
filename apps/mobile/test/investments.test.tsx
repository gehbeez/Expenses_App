import * as application from '@expense-planner/application';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import {
  HoldingDetailScreen,
  InvestmentsScreen,
  TradeScreen,
} from '../src/investments/InvestmentScreens.tsx';
import { InvestmentWalletSection } from '../src/investments/InvestmentWalletSection.tsx';
import { renderIn } from './helpers.tsx';

// EP-043 PR D: S34, a holding, the trade form and S07's Investment section on Android. The use
// cases and their figures are tested in packages/application (investmentScreens.test.ts); these
// check what the screens show and that they never fill a missing valuation with zero.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  investmentsOverview: jest.fn(),
  holdingDetail: jest.fn(),
  openTradeEditor: jest.fn(),
  saveTrade: jest.fn(),
  investmentWalletDetail: jest.fn(),
  startInvestmentTracking: jest.fn(),
}));
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: jest.fn(),
    canGoBack: () => true,
  }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const holding = {
  id: 'h1',
  name: null,
  form: 'bar',
  purity: { kind: 'karat', karat: 24 },
  currency: 'SAR',
  note: null,
  status: 'posted',
  deletedAt: null,
} as unknown as application.HoldingRow['holding'];

const row = (changes: Partial<application.HoldingRow> = {}) =>
  ({
    holding,
    grams: '10',
    pureGrams: '10',
    remainingCostMinor: 250_000,
    averageCostPerGramMinor: 25_000,
    valueMinor: null,
    unrealizedGainMinor: null,
    realizedGainMinor: 0,
    price: null,
    sold: false,
    oversold: false,
    lines: [],
    voided: [],
    status: { kind: 'unavailable' },
    ...changes,
  }) as unknown as application.HoldingRow;

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: {
      profile: { timeZone: 'Asia/Riyadh', baseCurrency: 'SAR' } as never,
      session: {} as never,
    },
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

function renderWith(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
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

describe('EP-043 PR D: S34 on Android', () => {
  it('shows one Buy gold action while there is nothing', async () => {
    mocked.investmentsOverview.mockResolvedValue({
      today: '2026-11-04',
      holdings: [],
      sold: [],
      holdingTotals: [],
      wallets: [],
      walletTotals: [],
    });
    await renderWith(<InvestmentsScreen />);
    expect(await screen.findByTestId('investments-empty')).toBeTruthy();
    expect(screen.getAllByTestId('inv-buy-gold')).toHaveLength(1);
  });

  it.each(['en', 'ar'] as const)(
    'says when totals are incomplete and never shows a missing value as zero (%s)',
    async (language) => {
      mocked.investmentsOverview.mockResolvedValue({
        today: '2026-11-04',
        holdings: [
          row(),
          row({
            holding: { ...holding, id: 'h2', name: 'Coins' },
            valueMinor: 30_000,
            unrealizedGainMinor: 5_000,
            status: { kind: 'outdated', date: '2026-09-01', ageDays: 64 },
          }),
        ],
        sold: [],
        holdingTotals: [
          {
            currency: 'SAR',
            count: 2,
            valued: 1,
            remainingCostMinor: 275_000,
            valuedCostMinor: 25_000,
            valueMinor: 30_000,
            unrealizedGainMinor: 5_000,
            realizedGainMinor: 0,
            withheld: 0,
          },
        ],
        wallets: [],
        walletTotals: [],
      });
      await renderWith(<InvestmentsScreen />, language);
      expect(await screen.findByTestId('gold-total-incomplete')).toBeTruthy();
      expect(
        screen.getAllByText(language === 'en' ? /1 of 2 valued/ : /1 من 2/).length,
      ).toBeGreaterThan(0);
      // The unvalued holding names its status, not a value of zero.
      expect(
        screen.getAllByText(language === 'en' ? /Valuation unavailable/ : /التقييم غير متاح/)
          .length,
      ).toBeGreaterThan(0);
      expect(
        screen.getAllByText(language === 'en' ? /Outdated estimate/ : /تقدير قديم/).length,
      ).toBeGreaterThan(0);
      await fireEvent.press(screen.getByTestId('holding-row-Coins'));
      expect(mockPush).toHaveBeenCalledWith({ pathname: '/holding', params: { id: 'h2' } });
    },
  );
});

describe('EP-043 PR D: a holding and its trade form on Android', () => {
  it('shows cost, realized gain and Add price; no value without a price', async () => {
    mocked.holdingDetail.mockResolvedValue({
      today: '2026-11-04',
      figures: row(),
      status: { kind: 'unavailable' },
      prices: [],
      wallets: {},
    } as unknown as application.HoldingDetail);
    await renderWith(<HoldingDetailScreen id="h1" />);
    expect(await screen.findByTestId('holding-cost')).toBeTruthy();
    expect(screen.queryByTestId('holding-value')).toBeNull();
    expect(screen.getByTestId('holding-status')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('holding-sell'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/holding-trade',
      params: { side: 'sell', id: 'h1' },
    });
  });

  it('refuses an empty weight before saving, and saves once with the ids it opened with', async () => {
    const editor = {
      side: 'buy',
      holding: null,
      trades: [],
      ids: { holdingId: 'h9', tradeId: 't9', movementId: 'm9', key: 'k9' },
      today: '2026-11-04',
      timeZone: 'Asia/Riyadh',
      baseCurrency: 'SAR',
      currencies: ['SAR'],
      wallets: [{ id: 'w1', name: 'Cash', currency: 'SAR' }],
      heldGrams: '0',
      form: {
        name: '',
        form: 'bar',
        purityKind: 'karat',
        karat: '24',
        fineness: '',
        currency: 'SAR',
        weight: '',
        unit: 'g',
        walletId: 'w1',
        date: '2026-11-04',
        price: '',
        makingCharges: '',
        tax: '',
        fees: '',
        gross: '',
        sellingCosts: '',
        conversionMode: 'rate',
        rate: '',
        rateDate: '2026-11-04',
        converted: '',
        note: '',
      },
    } as unknown as application.TradeEditor;
    mocked.openTradeEditor.mockResolvedValue(editor);
    mocked.saveTrade.mockResolvedValue({ holdingId: 'h9' } as never);
    await renderWith(<TradeScreen side="buy" id={null} />);
    await fireEvent.press(await screen.findByTestId('trade-save'));
    expect(await screen.findByTestId('trade-error')).toBeTruthy();
    expect(mocked.saveTrade).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('trade-weight'), '10');
    await fireEvent.changeText(screen.getByTestId('trade-price'), '2500');
    expect(screen.getByTestId('preview-cash')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('trade-save'));
    await waitFor(() => expect(mocked.saveTrade).toHaveBeenCalledTimes(1));
    expect(mocked.saveTrade.mock.calls[0]![2].ids).toEqual(editor.ids);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/holding', params: { id: 'h9' } }),
    );
  });
});

describe('EP-043 PR D: S07 Investment section on Android', () => {
  const usd = {
    id: 'w2',
    name: 'Broker',
    type: 'bank',
    currency: 'USD',
    archivedAt: null,
    deletedAt: null,
  } as never;

  it('warns before tracking, and keeps an empty opening cost unknown', async () => {
    mocked.investmentWalletDetail.mockResolvedValue(null);
    mocked.startInvestmentTracking.mockResolvedValue(usd);
    await renderWith(<InvestmentWalletSection wallet={usd} />);
    await fireEvent.press(await screen.findByTestId('investment-start'));
    expect(screen.getByTestId('investment-warning')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('investment-confirm'));
    await waitFor(() =>
      expect(mocked.startInvestmentTracking).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        usd,
        {
          periodId: 'k',
          openingCostMinor: null,
        },
      ),
    );
  });

  it('shows nothing on a cash wallet', async () => {
    mocked.investmentWalletDetail.mockResolvedValue(null);
    const cash = {
      id: 'w1',
      name: 'Cash',
      type: 'cash',
      currency: 'SAR',
      archivedAt: null,
      deletedAt: null,
    } as never;
    await renderWith(<InvestmentWalletSection wallet={cash} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('investment-section')).toBeNull();
  });
});
