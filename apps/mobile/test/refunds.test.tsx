import * as application from '@expense-planner/application';
import type { Refund, Wallet } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { RefundDetailScreen, RefundEditorScreen } from '../src/refunds/RefundScreens.tsx';
import { RefundLines } from '../src/refunds/RefundLines.tsx';
import { renderIn } from './helpers.tsx';

// Screens only: the use cases run against real repositories in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  openRefundEditor: jest.fn(),
  saveRefund: jest.fn(),
  refundDetail: jest.fn(),
  refundLinkOptions: jest.fn(),
  linkRefundTo: jest.fn(),
  voidRefund: jest.fn(),
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
}));

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: mockPush,
    back: mockBack,
    canGoBack: () => true,
  }),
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
const wallet: Wallet = {
  ...meta,
  id: 'w1',
  name: 'Cash',
  currency: 'SAR',
  type: 'cash',
  icon: null,
  sortOrder: 0,
  archivedAt: null,
};
const refund: Refund = {
  ...meta,
  id: 'r1',
  walletId: 'w1',
  amountMinor: 3000,
  currency: 'SAR',
  appliedAmountMinor: 3000,
  appliedCurrency: 'SAR',
  rate: null,
  rateDate: null,
  originalTransactionId: null,
  categoryId: 'c1',
  note: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  occurredAt: '2026-11-04T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-04',
};
const editor: application.RefundEditor = {
  mode: 'create',
  refundId: 'r1',
  editing: null,
  timeZone: 'Asia/Riyadh',
  wallets: [wallet],
  categories: [],
  original: {
    transaction: {
      ...meta,
      id: 't1',
      kind: 'expense',
      walletId: 'w1',
      categoryId: 'c1',
      amountMinor: 10000,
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
    },
    categoryName: 'Groceries',
    refundableMinor: 7000,
  },
  prefilledLocalDateTime: '2026-11-05T10:00',
  form: {
    walletId: 'w1',
    amount: '',
    appliedAmount: '',
    rate: '',
    categoryId: '',
    localDateTime: '2026-11-05T10:00',
    note: '',
  },
};
const detail = (over: Partial<application.RefundDetail> = {}): application.RefundDetail => ({
  incomeReturn: null,
  returnLines: null,
  refund,
  wallet,
  tags: [],
  event: null,
  categoryName: 'Transport',
  original: null,
  edited: false,
  voided: false,
  ...over,
});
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

function renderScreen(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>{element}</AppContext>
    </QueryClientProvider>,
  );
}

describe('refund form (EP-063)', () => {
  it('shows what can still be refunded, saves, and opens the refund', async () => {
    mocked.openRefundEditor.mockResolvedValue(editor);
    mocked.saveRefund.mockResolvedValue(refund);
    await renderScreen(<RefundEditorScreen request={{ action: 'create', originalId: 't1' }} />);
    expect(await screen.findByTestId('refund-refundable')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('refund-amount'), '30');
    await fireEvent.press(screen.getByTestId('refund-save'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mocked.saveRefund.mock.calls[0]?.[3].amount).toBe('30');
    expect((mockReplace.mock.calls as unknown[][])[0]?.[0]).toMatchObject({
      params: { type: 'refund', id: 'r1' },
    });
  });

  it('shows an over-cap rejection in Arabic and stays on the form', async () => {
    mocked.openRefundEditor.mockResolvedValue(editor);
    mocked.saveRefund.mockRejectedValue(new application.RefundError('overCap', 'over'));
    await renderScreen(
      <RefundEditorScreen request={{ action: 'create', originalId: 't1' }} />,
      'ar',
    );
    await fireEvent.press(await screen.findByTestId('refund-save'));
    expect(await screen.findByText('هذا أكبر من المبلغ المتبقي القابل للاسترداد.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('refund detail (EP-063)', () => {
  it('deletes only after a confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mocked.refundDetail.mockResolvedValue(detail());
    mocked.voidRefund.mockResolvedValue(refund);
    await renderScreen(<RefundDetailScreen id="r1" />);
    await fireEvent.press(await screen.findByTestId('refund-delete'));
    expect(mocked.voidRefund).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
    await waitFor(() => expect(mocked.voidRefund).toHaveBeenCalled());
  });

  it('warns before linking, and asks for a choice', async () => {
    mocked.refundDetail.mockResolvedValue(detail());
    mocked.refundLinkOptions.mockResolvedValue([
      {
        transaction: editor.original!.transaction,
        categoryName: 'Groceries',
        walletName: 'Cash',
        refundableMinor: 7000,
      },
    ]);
    mocked.linkRefundTo.mockResolvedValue(refund);
    await renderScreen(<RefundDetailScreen id="r1" />);
    expect(await screen.findByTestId('refund-unlinked')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('refund-link'));
    expect(await screen.findByTestId('refund-link-warning')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('refund-link-confirm'));
    await waitFor(() => expect(mocked.linkRefundTo).toHaveBeenCalled());
    expect(mocked.linkRefundTo.mock.calls[0]?.[3]).toBeNull();
  });

  it('a voided refund offers no actions', async () => {
    mocked.refundDetail.mockResolvedValue(detail({ voided: true }));
    await renderScreen(<RefundDetailScreen id="r1" />);
    expect(await screen.findByText('Deleted')).toBeTruthy();
    expect(screen.queryByTestId('refund-delete')).toBeNull();
    expect(screen.queryByTestId('refund-edit')).toBeNull();
  });
});

describe('gross and refund lines (ADR-025)', () => {
  it('appear only when refunds exist', async () => {
    await renderScreen(<RefundLines currency="SAR" grossMinor={1000} refundsMinor={0} />);
    expect(screen.queryByTestId('refund-lines')).toBeNull();
    await renderScreen(<RefundLines currency="SAR" grossMinor={1000} refundsMinor={300} />);
    expect(screen.getByTestId('refund-lines')).toBeTruthy();
  });
});
