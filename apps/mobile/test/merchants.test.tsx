import * as application from '@expense-planner/application';
import type { Merchant, Product } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { NamedSelector } from '../src/merchants/MerchantSelector.tsx';
import {
  MerchantDetailScreen,
  MerchantEditorScreen,
  MerchantsScreen,
} from '../src/merchants/MerchantScreens.tsx';
import { ProductDetailScreen, ProductsScreen } from '../src/merchants/ProductScreens.tsx';
import { renderIn } from './helpers.tsx';

// EP-045 (ADR-053): the S31 and S32 screens and the merchant picker on Android. The use cases
// are tested in packages/application (merchants.test.ts).
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  merchantList: jest.fn(),
  merchantDetail: jest.fn(),
  openMerchantEditor: jest.fn(),
  saveMerchant: jest.fn(),
  createMerchantNamed: jest.fn(),
  productList: jest.fn(),
  productDetail: jest.fn(),
  historyFilterOptions: jest.fn(),
}));
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const meta = {
  ownerId: 'p',
  createdAt: '2026-12-16T09:00:00.000Z',
  updatedAt: '2026-12-16T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};
const merchant = (changes: Partial<Merchant> = {}): Merchant => ({
  ...meta,
  id: 'm1',
  name: 'Corner Shop',
  note: null,
  rating: 4,
  ...changes,
});
const product = (changes: Partial<Product> = {}): Product => ({
  ...meta,
  id: 'p1',
  name: 'Rice',
  brand: null,
  defaultUnit: 'kg',
  ...changes,
});
const point = (date: string, perUnitMinor: number, totalMinor: number) => ({
  receiptId: `r-${date}`,
  date,
  merchantId: 'm1',
  merchantName: 'Corner Shop',
  currency: 'SAR' as const,
  quantity: '2',
  unit: 'kg',
  totalMinor,
  perUnitMinor,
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

describe('EP-045: S31 merchants on Android', () => {
  it('shows one action while there is no merchant and no receipt name', async () => {
    mocked.merchantList.mockResolvedValue({ month: '2026-12', rows: [], suggestions: [] });
    await renderWith(<MerchantsScreen />);
    expect(await screen.findByTestId('merchants-empty')).toBeTruthy();
    expect(screen.getAllByTestId('merchant-add')).toHaveLength(1);
  });

  it('lists a merchant with this month spending, and adds a receipt name on a tap (M3)', async () => {
    mocked.merchantList.mockResolvedValue({
      month: '2026-12',
      rows: [
        {
          merchant: merchant(),
          thisMonth: [
            {
              month: '2026-12',
              currency: 'SAR',
              grossMinor: 7000,
              refundsMinor: 1500,
              netMinor: 5500,
            },
          ],
        },
      ],
      suggestions: ['Bakery'],
    });
    mocked.createMerchantNamed.mockResolvedValue(merchant({ id: 'm2', name: 'Bakery' }));
    await renderWith(<MerchantsScreen />);
    expect(await screen.findByText('Corner Shop')).toBeTruthy();
    expect(screen.getByText(/55\.00/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('merchant-suggestion-add-Bakery'));
    await waitFor(() =>
      expect(mocked.createMerchantNamed).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'Bakery',
      ),
    );
  });

  it('the detail lists spending by month and opens S03 for that month and currency', async () => {
    mocked.historyFilterOptions.mockResolvedValue({
      wallets: [],
      categories: { expense: [], income: [] },
    } as never);
    mocked.merchantDetail.mockResolvedValue({
      merchant: merchant(),
      months: [
        { month: '2026-12', currency: 'SAR', grossMinor: 7000, refundsMinor: 1500, netMinor: 5500 },
      ],
      latest: [],
      transactionCount: 0,
      products: [],
    });
    await renderWith(<MerchantDetailScreen id="m1" />);
    expect(await screen.findByTestId('merchant-spending')).toHaveTextContent(/55\.00/);
    expect(screen.getByLabelText('Rated 4 of 5')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('merchant-month-2026-12-SAR'));
    const [route] = mockPush.mock.calls[0] as [{ pathname: string; params: object }];
    expect(route.pathname).toBe('/transactions');
    expect(route.params).toMatchObject({
      merchant: 'm1',
      type: 'expense,refund',
      currency: 'SAR',
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('the form refuses a name in use and saves a rating', async () => {
    mocked.openMerchantEditor.mockResolvedValue({
      merchant: null,
      form: { name: '', note: '', rating: '' },
    });
    mocked.saveMerchant
      .mockRejectedValueOnce({ existingId: 'm9' })
      .mockResolvedValueOnce(merchant());
    await renderWith(<MerchantEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('merchant-name'), 'Corner Shop');
    await fireEvent.press(screen.getByTestId('merchant-save'));
    expect(await screen.findByText('Another merchant already has this name.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('merchant-save'));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/merchant', params: { id: 'm1' } }),
    );
  });

  it('Arabic labels', async () => {
    mocked.merchantList.mockResolvedValue({ month: '2026-12', rows: [], suggestions: [] });
    await renderWith(<MerchantsScreen />, 'ar');
    expect(await screen.findByText('المتاجر')).toBeTruthy();
  });
});

describe('EP-045: S32 products on Android', () => {
  it('lists a product with its latest price per unit', async () => {
    mocked.productList.mockResolvedValue([
      { product: product(), latest: point('2026-12-10', 1200, 2400), displayUnit: 'kg' },
    ]);
    await renderWith(<ProductsScreen />);
    expect(await screen.findByText('Rice')).toBeTruthy();
    expect(screen.getByText(/12\.00.*per kg/)).toBeTruthy();
  });

  it('the detail shows latest, lowest and the change, never converted', async () => {
    const older = point('2026-12-01', 1000, 2000);
    const newer = point('2026-12-10', 1200, 2400);
    mocked.productDetail.mockResolvedValue({
      product: product(),
      groups: [
        {
          currency: 'SAR',
          group: 'mass',
          displayUnit: 'kg',
          points: [older, newer],
          lowest: older,
          latest: newer,
          changeMinor: 200,
        },
      ],
    });
    await renderWith(<ProductDetailScreen id="p1" />);
    expect(await screen.findByTestId('price-latest')).toHaveTextContent(/12\.00/);
    expect(screen.getByTestId('price-lowest')).toHaveTextContent(/10\.00/);
    expect(screen.getByTestId('price-change')).toHaveTextContent(/Up .*2\.00/);
    expect(screen.getAllByTestId('price-point')).toHaveLength(2);
  });
});

describe('EP-045: the merchant picker on Android', () => {
  function Picker({
    onCreate,
  }: {
    onCreate: (name: string) => Promise<{ id: string; name: string }>;
  }) {
    const [id, setId] = useState('');
    return (
      <NamedSelector
        label="Merchant"
        icon="store"
        choices={[{ id: 'm1', name: 'Corner Shop' }]}
        value={id}
        noneLabel="No merchant"
        searchLabel="Search merchants"
        addLabel={(name) => `Add merchant “${name}”`}
        onChange={setId}
        onCreate={onCreate}
        testID="tx-merchant"
      />
    );
  }

  it('picks a merchant, or adds one from the search', async () => {
    const onCreate = jest.fn().mockResolvedValue({ id: 'm2', name: 'Bakery' });
    await renderWith(<Picker onCreate={onCreate} />);
    await fireEvent.press(screen.getByTestId('tx-merchant'));
    await fireEvent.press(screen.getByTestId('tx-merchant-choice-Corner Shop'));
    expect(screen.getByText('Corner Shop')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tx-merchant'));
    await fireEvent.changeText(screen.getByTestId('tx-merchant-search'), 'Bakery');
    await fireEvent.press(screen.getByTestId('tx-merchant-add'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Bakery'));
  });
});
