import * as application from '@expense-planner/application';
import type { Wallet } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { NewWalletScreen } from '../src/wallets/NewWalletScreen.tsx';
import { WalletDetailScreen } from '../src/wallets/WalletDetailScreen.tsx';
import { WalletsScreen } from '../src/wallets/WalletsScreen.tsx';
import { renderIn } from './helpers.tsx';

// Screens only: the use cases are covered against real repositories in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  walletOverview: jest.fn(),
  walletDetail: jest.fn(),
  createWallet: jest.fn(),
  moveWallet: jest.fn(),
  adjustWalletBalance: jest.fn(),
  deleteWallet: jest.fn(),
  updateWallet: jest.fn(),
  archiveWallet: jest.fn(),
}));
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const NBSP = ' ';
const wallet = (over: Partial<Wallet> = {}): Wallet => ({
  id: 'w1',
  ownerId: 'p',
  createdAt: '2026-11-04T09:00:00.000Z',
  updatedAt: '2026-11-04T09:00:00.000Z',
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  name: 'Cash',
  currency: 'SAR',
  type: 'cash',
  icon: null,
  sortOrder: 0,
  archivedAt: null,
  ...over,
});

let keys = 0;
const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { baseCurrency: 'SAR' } as never, session: {} as never },
  },
  deps: { ids: { newId: () => `key-${++keys}` } } as never,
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

let client: QueryClient;

function renderScreen(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  // gcTime Infinity: no cache-cleanup timer left running after a test.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>{element}</AppContext>
    </QueryClientProvider>,
  );
}

const entry = (kind: string, delta: number) => ({
  id: kind,
  entryType: kind === 'opening' ? 'OPENING' : 'ADJUSTMENT',
  deltaMinor: delta,
  occurredLocalDate: '2026-11-04',
});

const detail = (over: Partial<application.WalletDetail> = {}): application.WalletDetail => ({
  wallet: wallet(),
  balanceMinor: 110000,
  openingMinor: 120000,
  inUse: false,
  history: [
    {
      entry: entry('reconcile', -10000) as never,
      kind: 'reconcile',
      link: null,
      runningMinor: 110000,
      debtId: null,
      assetId: null,
      holdingId: null,
    },
    {
      entry: entry('corr', 20000) as never,
      kind: 'openingCorrection',
      link: null,
      runningMinor: 120000,
      debtId: null,
      assetId: null,
      holdingId: null,
    },
    {
      entry: entry('opening', 100000) as never,
      kind: 'opening',
      link: null,
      runningMinor: 100000,
      debtId: null,
      assetId: null,
      holdingId: null,
    },
  ],
  ...over,
});

describe('credit wallets (ADR-026)', () => {
  const credit = (name: string) => wallet({ id: name, name, type: 'credit' });

  it('S06 shows the amount owed with no warning, and labels the total', async () => {
    mocked.walletOverview.mockResolvedValue({
      active: [
        { wallet: credit('Visa'), balanceMinor: -30000 },
        { wallet: credit('Mada'), balanceMinor: 5000 },
        { wallet: wallet({ id: 'b', name: 'Bank', type: 'bank' }), balanceMinor: -2000 },
      ],
      archived: [],
      deleted: [],
      totals: [
        {
          currency: 'SAR',
          totalMinor: -27000,
          owedMinor: 30000,
          availableCashMinor: -2000,
          investmentMinor: null,
        },
      ],
      estimate: { status: 'notNeeded' },
    });
    await renderScreen(<WalletsScreen />);
    expect(await screen.findByText('Totals by currency, including amounts owed')).toBeTruthy();
    expect(screen.getByTestId('balance-label-Visa')).toHaveTextContent('Amount owed');
    expect(screen.getByTestId('balance-label-Mada')).toHaveTextContent('Credit balance');
    expect(screen.getByTestId('total-owed')).toBeTruthy();
    expect(screen.getAllByText('Negative balance')).toHaveLength(1);
    expect(screen.getByLabelText(`-SAR${NBSP}270.00`)).toBeTruthy();
  });

  it('S07 in Arabic shows the amount owed as a positive amount, with no warning', async () => {
    mocked.walletDetail.mockResolvedValue(
      detail({ wallet: credit('Visa'), balanceMinor: -30000, inUse: true }),
    );
    await renderScreen(<WalletDetailScreen id="Visa" />, 'ar');
    expect(await screen.findByTestId('balance-label')).toHaveTextContent('المبلغ المستحق');
    expect(screen.queryByText('هذا الرصيد أقل من الصفر.')).toBeNull();
  });

  it('S07 still warns on any other wallet below zero', async () => {
    mocked.walletDetail.mockResolvedValue(detail({ balanceMinor: -5 }));
    await renderScreen(<WalletDetailScreen id="w1" />);
    expect(await screen.findByText('This balance is below zero.')).toBeTruthy();
    expect(screen.getByTestId('balance-label')).toHaveTextContent('Balance');
  });
});

describe('S06 wallet list', () => {
  beforeEach(() => {
    mocked.walletOverview.mockResolvedValue({
      active: [
        { wallet: wallet(), balanceMinor: 100000 },
        { wallet: wallet({ id: 'w2', name: 'Bank', type: 'bank' }), balanceMinor: -2550 },
      ],
      archived: [{ wallet: wallet({ id: 'w3', name: 'Old', archivedAt: 'x' }), balanceMinor: 0 }],
      deleted: [],
      totals: [
        {
          currency: 'SAR',
          totalMinor: 97450,
          owedMinor: null,
          availableCashMinor: 50000,
          investmentMinor: null,
        },
      ],
      estimate: { status: 'notNeeded' },
    });
  });

  it('shows balances, totals, the negative badge and the archived section', async () => {
    await renderScreen(<WalletsScreen />);
    expect(await screen.findByLabelText(`SAR${NBSP}974.50`)).toBeTruthy();
    expect(screen.getByLabelText(`SAR${NBSP}1,000.00`)).toBeTruthy();
    expect(screen.getByLabelText(`-SAR${NBSP}25.50`)).toBeTruthy();
    expect(screen.getByText('Negative balance')).toBeTruthy();
    expect(screen.queryByText('Old')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Archived (1)' }));
    expect(screen.getByText('Old')).toBeTruthy();
  });

  it('moves a wallet and opens details', async () => {
    mocked.moveWallet.mockResolvedValue();
    await renderScreen(<WalletsScreen />);
    expect(
      await screen.findByRole('button', { name: 'Move Cash up', disabled: true }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Move Bank up' }));
    expect(mocked.moveWallet).toHaveBeenCalledWith(value.deps, expect.anything(), 'w2', 'up');
    await fireEvent.press(screen.getByTestId('wallet-Cash'));
    expect(mockPush).toHaveBeenCalledWith('/wallets/w1');
  });

  it('is translated in Arabic', async () => {
    await renderScreen(<WalletsScreen />, 'ar');
    expect(await screen.findByText('الإجماليات حسب العملة')).toBeTruthy();
    expect(screen.getByText('رصيد سالب')).toBeTruthy();
  });
});

describe('S07 create', () => {
  it('creates with one key per form and opens the new wallet', async () => {
    mocked.createWallet.mockResolvedValue(wallet({ id: 'new' }));
    await renderScreen(<NewWalletScreen />);
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Cash');
    await fireEvent.press(screen.getByTestId('type-bank'));
    await fireEvent.changeText(screen.getByLabelText('Opening balance'), '-87.25');
    expect(screen.getByLabelText(`-SAR${NBSP}87.25`)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Create wallet' }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/wallets/new'));
    const [, , form, key] = mocked.createWallet.mock.calls[0]!;
    expect(form).toEqual({ name: 'Cash', type: 'bank', currency: 'SAR', openingBalance: '-87.25' });
    expect(key).toMatch(/^key-/);
  });

  it('shows the field problem', async () => {
    mocked.createWallet.mockRejectedValue(new application.WalletError('name', 'x'));
    await renderScreen(<NewWalletScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Create wallet' }));
    expect(await screen.findByText('Enter a name of up to 80 characters.')).toBeTruthy();
  });
});

describe('S07 detail', () => {
  it('shows balance, opening and history, and adjusts with a confirmation', async () => {
    mocked.walletDetail.mockResolvedValue(detail());
    mocked.adjustWalletBalance.mockResolvedValue(90000);
    await renderScreen(<WalletDetailScreen id="w1" />);
    expect(await screen.findByText('Opening balance corrected')).toBeTruthy();
    expect(within(screen.getByTestId('opening')).getByLabelText(`SAR${NBSP}1,200.00`)).toBeTruthy();
    expect(screen.getAllByText('Balance after')).toHaveLength(3);

    await fireEvent.press(screen.getByRole('button', { name: 'Adjust balance' }));
    await fireEvent.changeText(screen.getByLabelText('Actual balance'), '900');
    expect(screen.getByLabelText(`-SAR${NBSP}200.00`)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(mocked.adjustWalletBalance).toHaveBeenCalledTimes(1));
    expect(mocked.adjustWalletBalance.mock.calls[0]?.[3]).toBe('900');
  });

  it('shows an entry from a newer version without a link, in both languages (FC-09)', async () => {
    const newer = detail({
      history: [
        {
          entry: entry('newer', -500) as never,
          kind: 'other',
          link: null,
          runningMinor: 109500,
          debtId: null,
          assetId: null,
          holdingId: null,
        },
        {
          entry: entry('known', -500) as never,
          kind: 'posting',
          link: { type: 'transaction', id: 't1' },
          runningMinor: 110000,
          debtId: null,
          assetId: null,
          holdingId: null,
        },
      ],
    });
    mocked.walletDetail.mockResolvedValue(newer);
    await renderScreen(<WalletDetailScreen id="w1" />);
    expect(await screen.findByText('Entry from a newer version')).toBeTruthy();
    expect(screen.getByTestId('history-other').props.accessibilityRole).toBeUndefined();
    await fireEvent.press(screen.getByTestId('history-other'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByTestId('history-posting').props.accessibilityRole).toBe('link');
    await fireEvent.press(screen.getByTestId('history-posting'));
    expect(mockPush).toHaveBeenCalledTimes(1);

    await renderScreen(<WalletDetailScreen id="w1" />, 'ar');
    expect(await screen.findByText('قيد من إصدار أحدث')).toBeTruthy();
  });

  it('labels a movement in both languages, with no link (EP-035)', async () => {
    const row = (kind: application.HistoryKind, id: string) => ({
      entry: entry(id, -100) as never,
      kind,
      link: null,
      runningMinor: 0,
      debtId: null,
      assetId: null,
      holdingId: null,
    });
    mocked.walletDetail.mockResolvedValue(
      detail({ history: [row('assetBuy', 'a'), row('debtBorrow', 'b'), row('holdingSell', 'c')] }),
    );
    await renderScreen(<WalletDetailScreen id="w1" />);
    expect(await screen.findByText('Asset purchase')).toBeTruthy();
    expect(screen.getByText('Loan received')).toBeTruthy();
    expect(screen.getByText('Investment sale')).toBeTruthy();
    expect(screen.getByTestId('history-assetBuy').props.accessibilityRole).toBeUndefined();
    await fireEvent.press(screen.getByTestId('history-assetBuy'));
    expect(mockPush).not.toHaveBeenCalled();

    await renderScreen(<WalletDetailScreen id="w1" />, 'ar');
    expect(await screen.findByText('شراء أصل')).toBeTruthy();
  });

  it('asks to update when a newer version saved the wallet (ADR-018)', async () => {
    mocked.walletDetail.mockResolvedValue(detail());
    mocked.updateWallet.mockRejectedValue(new application.WalletError('upgradeRequired', 'x'));
    await renderScreen(<WalletDetailScreen id="w1" />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit details' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/saved by a newer version of the app/)).toBeTruthy();
  });

  it('explains a conflict instead of overwriting', async () => {
    mocked.walletDetail.mockResolvedValue(detail());
    mocked.updateWallet.mockRejectedValue(new application.WalletError('conflict', 'x'));
    await renderScreen(<WalletDetailScreen id="w1" />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit details' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/This wallet changed on another screen/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  describe('while details refresh', () => {
    const disabled = (name: string) =>
      (screen.getByRole('button', { name }).props as { accessibilityState: { disabled: boolean } })
        .accessibilityState.disabled;

    /** Renders version 0, then starts a refresh that ends only when `finish` is called. */
    async function refreshing() {
      mocked.walletDetail.mockResolvedValueOnce(detail());
      await renderScreen(<WalletDetailScreen id="w1" />);
      await screen.findByRole('button', { name: 'Archive' });
      const { promise, resolve } = Promise.withResolvers<application.WalletDetail>();
      mocked.walletDetail.mockReturnValueOnce(promise);
      void client.invalidateQueries({ queryKey: ['wallets'] });
      await waitFor(() => expect(disabled('Archive')).toBe(true));
      return resolve;
    }

    it('guards every version-checked action and ignores a tap', async () => {
      const finish = await refreshing();
      for (const name of [
        'Edit details',
        'Adjust balance',
        'Change opening balance',
        'Delete wallet',
      ]) {
        expect(disabled(name)).toBe(true);
      }
      await fireEvent.press(screen.getByRole('button', { name: 'Archive' }));
      expect(mocked.archiveWallet).not.toHaveBeenCalled();

      finish(detail({ wallet: wallet({ version: 1 }) }));
      await waitFor(() => expect(disabled('Archive')).toBe(false));
    });

    it('archives with the refreshed version', async () => {
      const finish = await refreshing();
      finish(detail({ wallet: wallet({ version: 1 }) }));
      await waitFor(() => expect(disabled('Archive')).toBe(false));
      mocked.archiveWallet.mockResolvedValue(wallet({ version: 2 }));
      mocked.walletDetail.mockResolvedValue(detail({ wallet: wallet({ version: 2 }) }));
      await fireEvent.press(screen.getByRole('button', { name: 'Archive' }));
      await waitFor(() =>
        expect(mocked.archiveWallet).toHaveBeenCalledWith(
          expect.anything(),
          expect.anything(),
          expect.objectContaining({ version: 1 }),
        ),
      );
    });

    it('survives rapid reorders: the last refresh decides the version', async () => {
      const finish = await refreshing();
      void client.invalidateQueries({ queryKey: ['wallets'] });
      void client.invalidateQueries({ queryKey: ['wallets'] });
      expect(disabled('Archive')).toBe(true);
      finish(detail({ wallet: wallet({ version: 3 }) }));
      await waitFor(() => expect(disabled('Archive')).toBe(false));
    });

    it('shows no loading screen, so balances stay visible', async () => {
      const finish = await refreshing();
      expect(screen.getByTestId('balance')).toBeTruthy();
      finish(detail());
      await waitFor(() => expect(disabled('Archive')).toBe(false));
    });
  });

  it('saves an open form against the version it was opened with', async () => {
    mocked.walletDetail.mockResolvedValue(detail());
    mocked.updateWallet.mockRejectedValue(new application.WalletError('conflict', 'x'));
    await renderScreen(<WalletDetailScreen id="w1" />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit details' }));

    // A newer version arrives while the form is open.
    mocked.walletDetail.mockResolvedValue(detail({ wallet: wallet({ version: 5, name: 'New' }) }));
    await client.invalidateQueries({ queryKey: ['wallets'] });
    await screen.findByText('New');

    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mocked.updateWallet).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ version: 0 }),
        expect.anything(),
      ),
    );
    expect(await screen.findByText(/This wallet changed on another screen/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(screen.queryByTestId('edit-name')).toBeNull());
    expect(screen.queryByText(/This wallet changed on another screen/)).toBeNull();
  });

  it('offers archive only when the wallet is in use, and warns about a negative balance', async () => {
    mocked.walletDetail.mockResolvedValue(detail({ inUse: true, balanceMinor: -5 }));
    await renderScreen(<WalletDetailScreen id="w1" />, 'ar');
    expect(await screen.findByText('لهذه المحفظة سجل مالي، لذا يمكن أرشفتها فقط.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'حذف المحفظة' })).toBeNull();
    expect(screen.getByText('هذا الرصيد أقل من الصفر.')).toBeTruthy();
  });

  it('asks before deleting an unused wallet', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mocked.walletDetail.mockResolvedValue(detail());
    mocked.deleteWallet.mockResolvedValue();
    await renderScreen(<WalletDetailScreen id="w1" />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete wallet' }));
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    expect(alert.mock.calls[0]?.[1]).toBe('Delete Cash? You can restore it from Recently deleted.');
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    alert.mockRestore();
  });
});
