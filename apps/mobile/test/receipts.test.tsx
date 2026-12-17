import * as application from '@expense-planner/application';
import type { Transaction } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { ReceiptScreen } from '../src/transactions/ReceiptScreen.tsx';
import { renderIn } from './helpers.tsx';

// EP-017 PR B: S18 on Android. The figures come from the real application functions; loading
// and saving are mocked, as the use cases run against real repositories in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  receiptEditor: jest.fn(),
  saveReceiptForm: jest.fn(),
  deleteReceiptOf: jest.fn(),
}));
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: mockBack, canGoBack: () => true }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const meta = {
  ownerId: 'p',
  createdAt: '2026-11-04T09:00:00.000Z',
  updatedAt: '2026-11-04T09:00:00.000Z',
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};
const payment: Transaction = {
  ...meta,
  id: 't1',
  kind: 'expense',
  walletId: 'w1',
  categoryId: 'c1',
  amountMinor: 5000,
  currency: 'SAR',
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  transferId: null,
  occurredAt: '2026-11-04T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-04',
};
const editor: application.ReceiptEditor = {
  openedFrom: 't1',
  subject: { transactionId: 't1', groupId: null },
  currency: 'SAR',
  payments: [{ transaction: payment, walletName: 'Cash' }],
  paidMinor: 5000,
  singleCategory: null,
  categories: [],
  receipt: null,
  receiptId: 'rc1',
  duplicatePhotoTransactionIds: [],
  others: [],
  merchants: [],
  products: [],
  initial: {
    merchantId: '',
    merchantName: '',
    receiptDate: '2026-11-04',
    invoiceNumber: '',
    pricesIncludeTax: true,
    lines: [application.emptyReceiptLine('item', 'c1')],
  },
};
const value: AppContextValue = {
  app: { status: 'ready', deviceId: 'd', active: { profile: {} as never, session: {} as never } },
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

function renderScreen(language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <ReceiptScreen id="t1" />
      </AppContext>
    </QueryClientProvider>,
  );
}

describe('S18 receipt (EP-017)', () => {
  it('confirms only once the lines add up, after showing the categories', async () => {
    mocked.receiptEditor.mockResolvedValue(editor);
    mocked.saveReceiptForm.mockResolvedValue({} as never);
    await renderScreen();
    await fireEvent.changeText(await screen.findByTestId('receipt-description-0'), 'Rice');
    await fireEvent.changeText(screen.getByTestId('receipt-unitPrice-0'), '20');
    expect(screen.getByTestId('receipt-left')).toHaveTextContent(/Left to add: .*30\.00/);
    expect(screen.getByTestId('receipt-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('receipt-quantity-0'), '2.5');
    expect(screen.getByTestId('receipt-left')).toHaveTextContent(
      'The lines add up to what was paid.',
    );
    await fireEvent.press(screen.getByTestId('receipt-confirm'));
    expect(screen.getByTestId('receipt-review')).toBeTruthy();
    expect(mocked.saveReceiptForm).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('receipt-confirm-final'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mocked.saveReceiptForm.mock.calls[0]?.[4]).toBe('confirm');
    expect(mocked.saveReceiptForm.mock.calls[0]?.[3].lines[0]).toMatchObject({
      description: 'Rice',
      quantity: '2.5',
      unitPrice: '20',
    });
  });

  it('names a refused line in Arabic and stays on the form', async () => {
    mocked.receiptEditor.mockResolvedValue(editor);
    mocked.saveReceiptForm.mockRejectedValue(new application.ReceiptFormError('description', 0));
    await renderScreen('ar');
    await fireEvent.press(await screen.findByTestId('receipt-save-draft'));
    expect(await screen.findByText('صِف الصنف في 200 حرف على الأكثر.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });
});
