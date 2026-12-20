import * as application from '@expense-planner/application';
import type { Transaction, Transfer } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { HistoryScreen } from '../src/history/HistoryScreen.tsx';
import { renderIn } from './helpers.tsx';

// Screens only: paging and filtering run against real repositories in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  transactionHistory: jest.fn(),
  historyFilterOptions: jest.fn(),
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
}));

const mocked = jest.mocked(application);
afterEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

const NBSP = ' ';
const meta = {
  ownerId: 'p',
  createdAt: '2026-11-04T09:00:00.000Z',
  updatedAt: '2026-11-04T09:00:00.000Z',
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};

function expense(id: string, amountMinor: number, over: Partial<Transaction> = {}): Transaction {
  return {
    ...meta,
    id,
    occurredAt: '2026-11-04T09:00:00.000Z',
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: '2026-11-04',
    kind: 'expense',
    walletId: 'w1',
    categoryId: 'c1',
    amountMinor,
    currency: 'SAR',
    note: null,
    priority: null,
    affectsBalance: true,
    inReports: true,
    status: 'posted',
    transferId: null,
    ...over,
  };
}

const transfer: Transfer = {
  ...meta,
  id: 'tr1',
  occurredAt: '2026-11-04T10:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-04',
  sourceWalletId: 'w1',
  destinationWalletId: 'w2',
  sourceAmountMinor: 4000,
  sourceCurrency: 'SAR',
  destinationAmountMinor: 4000,
  destinationCurrency: 'SAR',
  rate: null,
  note: null,
  status: 'posted',
};

function page(
  records: application.HistoryRow['record'][],
  next: string | null = null,
): application.HistoryPage {
  return {
    items: records,
    next,
    reporting: { includeBalanceExcluded: true },
    rows: records.map((record) =>
      record.type === 'transfer'
        ? {
            record,
            ref: { type: 'transfer', id: record.transfer.id },
            walletName: 'Cash',
            destinationName: 'Bank',
            categoryName: null,
            isFee: false,
          }
        : {
            record,
            ref: {
              type: 'transaction',
              id: (record as { transaction: { id: string } }).transaction.id,
            },
            walletName: 'Cash',
            destinationName: null,
            categoryName: 'Groceries',
            isFee: false,
          },
    ),
  };
}

const value: AppContextValue = {
  app: { status: 'ready', deviceId: 'd', active: { profile: {} as never, session: {} as never } },
  deps: { ids: { newId: () => 'key' } } as never,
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

function renderScreen(language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <HistoryScreen />
      </AppContext>
    </QueryClientProvider>,
  );
}

describe('S03 history (EP-011)', () => {
  it('shows day groups with income and expense totals, transfers and voided rows', async () => {
    mocked.transactionHistory.mockResolvedValue(
      page([
        { type: 'transfer', transfer },
        { type: 'transaction', transaction: expense('t1', 1250, { note: 'Weekly shop' }) },
        { type: 'transaction', transaction: expense('t2', 999, { status: 'void' }) },
      ]),
    );
    await renderScreen();
    await screen.findByTestId('day-2026-11-04');
    expect(screen.getByText('Wed, Nov 4, 2026')).toBeTruthy();
    expect(screen.getAllByTestId('history-row')).toHaveLength(3);
    expect(screen.getByText('Cash to Bank · 1:00 PM')).toBeTruthy();
    expect(screen.getByText('Weekly shop')).toBeTruthy();
    expect(screen.getAllByTestId('history-voided')).toHaveLength(1);
    // Day total: only the posted expense; the transfer and the voided one do not count.
    expect(screen.getByText('Expenses')).toBeTruthy();
    expect(screen.getAllByLabelText(new RegExp(`SAR${NBSP}12\\.50`))).toHaveLength(2); // row, day total
    expect(screen.getAllByLabelText(new RegExp(`SAR${NBSP}9\\.99`))).toHaveLength(1); // voided row
    expect(screen.getByTestId('history-end')).toBeTruthy();
    await fireEvent.press(screen.getAllByTestId('history-row')[0]!);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/transaction',
      params: { type: 'transfer', id: 'tr1' },
    });
  });

  it('loads the next page with the cursor', async () => {
    mocked.transactionHistory
      .mockResolvedValueOnce(page([{ type: 'transaction', transaction: expense('t1', 100) }], 'c1'))
      .mockResolvedValueOnce(
        page([
          {
            type: 'transaction',
            transaction: expense('t2', 200, { occurredLocalDate: '2026-11-03' }),
          },
        ]),
      );
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('history-more'));
    await screen.findByTestId('day-2026-11-03');
    expect(mocked.transactionHistory).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      'c1',
    );
    expect(screen.getAllByTestId('history-row')).toHaveLength(2);
  });

  it('offers to add a transaction when empty', async () => {
    mocked.transactionHistory.mockResolvedValue(page([]));
    await renderScreen();
    expect(await screen.findByText('No transactions yet.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('history-empty-add'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/add', params: {} });
  });

  it('reads filters from route parameters and clears them', async () => {
    mockParams = { type: 'income', q: 'shop' };
    mocked.transactionHistory.mockResolvedValue(page([]));
    await renderScreen();
    expect(await screen.findByText('No transactions match these filters.')).toBeTruthy();
    expect(mocked.transactionHistory.mock.calls[0]?.[1]).toMatchObject({
      text: 'shop',
      types: ['income'],
    });
    await fireEvent.press(screen.getByTestId('history-empty-clear'));
    expect(mockSetParams).toHaveBeenCalledWith({
      q: undefined,
      from: undefined,
      to: undefined,
      min: undefined,
      max: undefined,
      type: undefined,
      wallet: undefined,
      category: undefined,
      priority: undefined,
    });
  });

  it('keeps person, tag and event filters from route parameters (EP-039 PR B)', async () => {
    const P = '01890000-0000-7000-8000-000000000001';
    const T = '01890000-0000-7000-8000-000000000002';
    const E = '01890000-0000-7000-8000-000000000003';
    mockParams = { person: P, tag: T, event: E };
    mocked.transactionHistory.mockResolvedValue(page([]));
    await renderScreen();
    await waitFor(() => expect(mocked.transactionHistory).toHaveBeenCalled());
    expect(mocked.transactionHistory.mock.calls[0]?.[1]).toMatchObject({
      personIds: [P],
      tagIds: [T],
      eventIds: [E],
    });
  });

  it('applies S19 facets and amount bounds, rejecting a bad amount', async () => {
    mocked.transactionHistory.mockResolvedValue(page([]));
    mocked.historyFilterOptions.mockResolvedValue({
      wallets: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Cash' }],
      people: [],
      currencies: ['SAR'],
      categories: { expense: [], income: [] },
      tags: [],
      events: [],
      cards: [],
      merchants: [],
      assets: [],
      selfPersonId: null,
    });
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('history-filters'));
    await screen.findByTestId('screen-S19');
    await fireEvent.changeText(screen.getByTestId('filter-min'), '1,5');
    await fireEvent.press(screen.getByTestId('filter-apply'));
    expect(screen.getByText('Enter an amount such as 25 or 25.50.')).toBeTruthy();
    expect(mockSetParams).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('filter-min'), '10');
    await fireEvent.press(screen.getByTestId('filter-type-transfer'));
    await fireEvent.press(
      await screen.findByTestId('filter-wallet-00000000-0000-4000-8000-000000000001'),
    );
    await fireEvent.press(screen.getByTestId('filter-apply'));
    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith(
        expect.objectContaining({
          min: '10',
          type: 'transfer',
          wallet: '00000000-0000-4000-8000-000000000001',
        }),
      ),
    );
  });

  it('lists active filters as chips; removing one keeps the others (Phase 2E)', async () => {
    mockParams = { type: 'income,expense', q: 'shop' };
    mocked.transactionHistory.mockResolvedValue(page([]));
    await renderScreen();
    expect(await screen.findByLabelText('Remove filter: Search: shop')).toBeTruthy();
    expect(screen.getByLabelText('Remove filter: Income')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chip-type-income'));
    expect(mockSetParams).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'shop', type: 'expense' }),
    );
  });

  it('writes recurring, transfer, deleted and refund marks on rows (Phase 2E)', async () => {
    mocked.transactionHistory.mockResolvedValue(
      page([
        { type: 'transfer', transfer },
        { type: 'transaction', transaction: expense('t1', 500, { origin: 'recurring' }) },
        { type: 'transaction', transaction: expense('t2', 700, { status: 'void' }) },
      ]),
    );
    await renderScreen();
    await screen.findByTestId('day-2026-11-04');
    expect(screen.getByText('Recurring')).toBeTruthy();
    expect(screen.getAllByText('Transfer').length).toBeGreaterThanOrEqual(2); // title and mark
    expect(screen.getByTestId('history-voided')).toHaveTextContent('Deleted');
  });

  it('works in Arabic', async () => {
    mocked.transactionHistory.mockResolvedValue(page([]));
    await renderScreen('ar');
    expect(await screen.findByText('لا توجد معاملات بعد.')).toBeTruthy();
    expect(screen.getByText('المعاملات')).toBeTruthy();
  });
});
