import * as application from '@expense-planner/application';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { InstallmentPurchaseScreen } from '../src/debts/InstallmentScreens.tsx';
import { renderIn } from './helpers.tsx';

// EP-117 (ADR-054): "This is an asset" on the Android installment purchase form. The records it
// writes are tested in packages/application (installmentForms.test.ts); here, what the form sends.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  installmentPurchaseEditor: jest.fn(),
  saveInstallmentPurchase: jest.fn(),
}));
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn() }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());
// Something the loaded form renders leaves a real timer that keeps Jest running after the tests
// (not tracked down; the app is unaffected). Fake timers end with the file.
jest.useFakeTimers({ advanceTimers: true });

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

const editor = (): application.InstallmentPurchaseEditor => ({
  transactionId: 't',
  debtId: 'debt',
  assetId: 'asset',
  settlementId: 's',
  movementId: 'm',
  chargeIds: [],
  timeZone: 'Asia/Riyadh',
  wallets: [{ id: 'w', name: 'Cash', currency: 'SAR' } as never],
  expenseCategories: [],
  feesCategoryId: '',
  people: [],
  initial: {
    description: '',
    categoryId: '',
    amount: '',
    walletId: 'w',
    localDateTime: '2026-12-23T12:00',
    personId: '',
    counterpartyName: '',
    downPayment: '',
    charges: [],
    count: '12',
    frequency: 'monthly',
    firstDueDate: '2027-01-23',
    interestPerInstallment: '',
    reminderDaysBefore: null,
    asAsset: false,
    assetKind: 'vehicle',
    ownership: '100',
  },
});

async function renderForm(language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <InstallmentPurchaseScreen prefill={{}} />
      </AppContext>
    </QueryClientProvider>,
  );
}

describe('EP-117: "This is an asset" on the Android installment purchase form', () => {
  it('asks for the asset type and share instead of a category, and saves them', async () => {
    mocked.installmentPurchaseEditor.mockResolvedValue(editor());
    mocked.saveInstallmentPurchase.mockResolvedValue({ id: 'debt' } as never);
    await renderForm();
    expect(await screen.findByTestId('inst-category')).toBeTruthy();
    expect(screen.queryByTestId('inst-ownership')).toBeNull();
    await fireEvent(screen.getByTestId('inst-as-asset'), 'valueChange', true);
    expect(screen.queryByTestId('inst-category')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('inst-what'), 'Car');
    await fireEvent.changeText(screen.getByTestId('inst-price'), '60000');
    await fireEvent.changeText(screen.getByTestId('inst-ownership'), '50');
    await fireEvent.press(screen.getByText('Property'));
    await fireEvent.press(screen.getByTestId('inst-save'));
    await waitFor(() => expect(mocked.saveInstallmentPurchase).toHaveBeenCalled());
    expect(mocked.saveInstallmentPurchase.mock.calls[0]![3]).toMatchObject({
      asAsset: true,
      description: 'Car',
      amount: '60000',
      assetKind: 'property',
      ownership: '50',
    });
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/debt', params: { id: 'debt' } }),
    );
  });

  it('shows the share problem next to its field, in Arabic too', async () => {
    mocked.installmentPurchaseEditor.mockResolvedValue(editor());
    mocked.saveInstallmentPurchase.mockRejectedValue(
      new application.DebtError('ownership', 'not a share'),
    );
    await renderForm('ar');
    await fireEvent(await screen.findByTestId('inst-as-asset'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('inst-save'));
    expect(await screen.findByText('أدخل حصتك، أكثر من 0% وحتى 100%.')).toBeTruthy();
  });
});
