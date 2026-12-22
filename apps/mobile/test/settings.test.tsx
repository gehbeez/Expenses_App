import * as application from '@expense-planner/application';
import type { ExchangeRate } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { AppLockContext } from '../src/lock/AppLock.tsx';
import { RatesScreen } from '../src/settings/RatesScreen.tsx';
import { ResetSettings, SettingsScreen } from '../src/settings/SettingsScreen.tsx';
import { WalletsScreen } from '../src/wallets/WalletsScreen.tsx';
import { DataCard } from '../src/settings/DataCard.tsx';
import * as files from '../src/services/files.ts';
import { renderIn } from './helpers.tsx';

// Screens only: the use cases run against real repositories in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  settingsView: jest.fn(),
  ratesView: jest.fn(),
  changeReportSetting: jest.fn(),
  changeHijriDates: jest.fn(() => Promise.resolve()),
  changeBaseCurrency: jest.fn(),
  saveExchangeRate: jest.fn(),
  deleteExchangeRate: jest.fn(),
  walletOverview: jest.fn(),
  exportCsv: jest.fn(),
  exportXlsx: jest.fn(),
  planImport: jest.fn(),
  applyImport: jest.fn(),
}));
jest.mock('../src/services/files.ts', () => ({
  saveAndShare: jest.fn(() => Promise.resolve()),
  saveAndSharePieces: jest.fn(() => Promise.resolve()),
  pickText: jest.fn(() => Promise.resolve('type,wallet,currency,amount\n')),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { baseCurrency: 'SAR' } as never, session: {} as never },
  },
  deps: {} as never,
  createProfile: jest.fn(),
  createWallet: jest.fn(),
  finishOnboarding: jest.fn(),
  theme: 'system',
  setTheme: jest.fn(),
  profileChanged: jest.fn(),
  resetApp: jest.fn(() => Promise.resolve()),
  restoreApp: jest.fn(() => Promise.resolve()),
  adoptedApp: jest.fn(() => Promise.resolve()),
};

function renderScreen(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <AppLockContext value={{ lock: null, lockChanged: jest.fn() }}>{element}</AppLockContext>
      </AppContext>
    </QueryClientProvider>,
  );
}

const rate = (over: Partial<ExchangeRate> = {}): ExchangeRate => ({
  id: 'r1',
  ownerId: 'p',
  createdAt: '2026-11-03T09:00:00.000Z',
  updatedAt: '2026-11-03T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  currency: 'USD',
  quoteCurrency: 'SAR',
  rate: '3.75',
  setOn: '2026-11-03',
  source: 'manual',
  ...over,
});

const ratesOf = (rates: ExchangeRate[]): application.RatesView => ({
  baseCurrency: 'SAR',
  rates,
  otherRates: [],
  missing: [],
  choices: ['USD', 'EUR'],
});

beforeEach(() => {
  mocked.settingsView.mockResolvedValue({
    locale: 'en',
    baseCurrency: 'SAR',
    includeBalanceExcluded: true,
    approachingPercent: 80,
    weekStart: 0,
    hijri: false,
    lastExportAt: null,
  });
  mocked.ratesView.mockResolvedValue(ratesOf([rate()]));
  mocked.changeReportSetting.mockResolvedValue();
});

describe('S16 settings (EP-024)', () => {
  it('shows each group, and saves report settings and the theme', async () => {
    await renderScreen(<SettingsScreen />);
    expect(await screen.findByText('Financial preferences')).toBeTruthy();
    expect(screen.getByText('General')).toBeTruthy();
    expect(screen.getByText('Data and privacy')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'App lock, Off' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'English', checked: true })).toBeTruthy();
    expect(screen.getByText('Rates set: 1')).toBeTruthy();
    // EP-096: Hijri dates, off by default, in the General group.
    expect(screen.getByTestId('settings-hijri').props.value).toBe(false);
    await fireEvent(screen.getByTestId('settings-hijri'), 'valueChange', true);
    expect(mocked.changeHijriDates).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      true,
    );
    expect(screen.getByTestId('settings-hijri').props.value).toBe(true);
    await fireEvent(screen.getByTestId('include-excluded'), 'valueChange', false);
    expect(mocked.changeReportSetting).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      includeBalanceExcluded: false,
    });
    await fireEvent.press(screen.getByTestId('approaching-60'));
    expect(mocked.changeReportSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      {
        approachingPercent: 60,
      },
    );
    await fireEvent.press(screen.getByTestId('week-start-1'));
    expect(mocked.changeReportSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      {
        weekStart: 1,
      },
    );
    await fireEvent.press(screen.getByTestId('theme-dark'));
    expect(value.setTheme).toHaveBeenCalledWith('dark');
    await fireEvent.press(screen.getByTestId('settings-rates'));
    expect(mockPush).toHaveBeenCalledWith('/more/rates');
  });

  it('opens each longer flow on its own page (Batch 2)', async () => {
    await renderScreen(<SettingsScreen />);
    for (const [id, path] of [
      ['settings-lock', '/more/settings-lock'],
      ['settings-sync', '/more/sync'],
      ['settings-csv', '/more/settings-data'],
      ['settings-backup', '/more/settings-backup'],
      ['settings-privacy', '/more/settings-privacy'],
      ['settings-reset-link', '/more/settings-reset'],
    ] as const) {
      await fireEvent.press(await screen.findByTestId(id));
      expect(mockPush).toHaveBeenLastCalledWith(path);
    }
  });

  it('erases only after the checkbox and Erase', async () => {
    await renderScreen(<ResetSettings />);
    await fireEvent.press(await screen.findByTestId('settings-reset'));
    await fireEvent.press(screen.getByTestId('reset-erase'));
    expect(value.resetApp).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('reset-understand-understood'));
    await fireEvent.press(screen.getByTestId('reset-erase'));
    expect(value.resetApp).toHaveBeenCalledTimes(1);
  });

  it('is translated in Arabic', async () => {
    await renderScreen(<SettingsScreen />, 'ar');
    expect(await screen.findByText('التفضيلات المالية')).toBeTruthy();
    expect(screen.getByText('الأسعار المحددة: 1')).toBeTruthy();
  });
});

describe('exchange rates (EP-030)', () => {
  it('lists rates and saves a changed one with its version', async () => {
    mocked.saveExchangeRate.mockResolvedValue(rate({ rate: '3.8', version: 1 }));
    await renderScreen(<RatesScreen />);
    expect(await screen.findByText('1 USD = 3.75 SAR')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rate-edit-USD'));
    await fireEvent.changeText(screen.getByTestId('rate-value'), '3.8');
    await fireEvent.press(screen.getByTestId('rate-save'));
    await waitFor(() =>
      expect(mocked.saveExchangeRate).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { currency: 'USD', rate: '3.8' },
        0,
      ),
    );
  });

  it('shows the rate error from the use case', async () => {
    mocked.ratesView.mockResolvedValue(ratesOf([]));
    mocked.saveExchangeRate.mockRejectedValue(new application.RateError('rate', 'bad'));
    await renderScreen(<RatesScreen />);
    expect(await screen.findByText('No rates yet.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rate-save'));
    expect(
      await screen.findByText('Enter a rate above zero, with up to 6 decimal places.'),
    ).toBeTruthy();
  });
});

describe('S06 combined estimate (EP-030)', () => {
  const overview = (estimate: application.WalletOverview['estimate']) => ({
    active: [],
    archived: [],
    deleted: [],
    totals: [
      {
        currency: 'SAR' as const,
        totalMinor: 50000,
        owedMinor: null,
        availableCashMinor: 50000,
        investmentMinor: null,
      },
      {
        currency: 'USD' as const,
        totalMinor: 10000,
        owedMinor: null,
        availableCashMinor: 10000,
        investmentMinor: null,
      },
    ],
    estimate,
  });

  it('shows the estimate with the rate and its date', async () => {
    mocked.walletOverview.mockResolvedValue(
      overview({
        status: 'estimate',
        total: { currency: 'SAR', amountMinor: 87500 },
        rates: [{ currency: 'USD', rate: '3.75', setOn: '2026-11-03' }],
      }),
    );
    await renderScreen(<WalletsScreen />);
    expect(await screen.findByTestId('estimate')).toBeTruthy();
    expect(screen.getByText(/Estimate at your rates: .*875\.00/)).toBeTruthy();
    expect(screen.getByText(/USD: your rate of 3\.75 \(set Nov 3, 2026\)/)).toBeTruthy();
  });

  it('names the missing currencies and links to the rates', async () => {
    mocked.walletOverview.mockResolvedValue(overview({ status: 'missingRates', missing: ['USD'] }));
    await renderScreen(<WalletsScreen />);
    await fireEvent.press(await screen.findByTestId('estimate-missing'));
    expect(mockPush).toHaveBeenCalledWith('/more/rates');
  });
});

describe('S16 export and import (EP-027)', () => {
  it('exports and shares the CSV, and says how many rows', async () => {
    mocked.exportCsv.mockResolvedValue({
      fileName: 'expense-planner-2026-11-08.csv',
      text: 'x',
      rows: 7,
    });
    await renderScreen(<DataCard />);
    await fireEvent.press(screen.getByTestId('export-csv'));
    expect(await screen.findByText('Rows exported: 7')).toBeTruthy();
    expect(jest.mocked(files.saveAndShare)).toHaveBeenCalledWith(
      'expense-planner-2026-11-08.csv',
      'x',
      'text/csv',
    );
  });

  it('exports and shares the Excel workbook in pieces, with headers in the profile language (EP-066)', async () => {
    const parts = [new Uint8Array([0x50, 0x4b]), new Uint8Array([3, 4])];
    mocked.exportXlsx.mockResolvedValue({
      fileName: 'expense-planner-2026-11-29.xlsx',
      parts,
      size: 4,
      rows: 3,
    });
    await renderScreen(<DataCard />);
    await fireEvent.press(screen.getByTestId('export-xlsx'));
    expect(await screen.findByText('Rows exported: 3')).toBeTruthy();
    expect(jest.mocked(files.saveAndSharePieces)).toHaveBeenCalledWith(
      'expense-planner-2026-11-29.xlsx',
      parts,
      application.XLSX_MIME,
    );
    const labelsFor = mocked.exportXlsx.mock.calls[0]![2];
    expect(labelsFor('ar').sheet).toBe('المعاملات');
    expect(labelsFor('en').columns.amount).toBe('Amount');
  });

  it('previews a picked file, then imports the new rows and ticked duplicates', async () => {
    const line = (n: number, outcome: application.ImportOutcome): application.ImportLine => ({
      line: n,
      type: 'expense',
      localDate: '2026-11-02',
      wallet: 'Cash',
      amount: '40',
      currency: 'SAR',
      note: '',
      outcome,
      op: null,
    });
    mocked.planImport.mockResolvedValue({
      fileId: 'f',
      lines: [
        line(2, { kind: 'new' }),
        line(3, { kind: 'duplicate', reason: 'sameValues' }),
        line(4, { kind: 'error', problem: 'currency' }),
      ],
      newWallets: [{ name: 'Cash', currency: 'SAR', type: 'cash', openingMinor: 0, opened: null }],
      newCategories: [],
      counts: { new: 1, duplicate: 1, skipped: 0, error: 1 },
      debtMovements: 0,
      returns: { cashImported: [], debtSkipped: [] },
      newTags: [],
      newPeople: [],
      newEvents: [],
      newMerchants: [],
    });
    mocked.applyImport.mockResolvedValue({ imported: 2, failed: [] });
    await renderScreen(<DataCard />);
    await fireEvent.press(screen.getByTestId('import-choose'));
    expect(await screen.findByText('New: 1')).toBeTruthy();
    expect(screen.getByText('Wallets to create: Cash (SAR)')).toBeTruthy();
    expect(screen.getByText('Unknown currency')).toBeTruthy();
    expect(screen.getByText('Looks like an existing record')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('import-anyway-3'));
    await fireEvent.press(screen.getByTestId('import-confirm'));
    expect(await screen.findByText('Records imported: 2')).toBeTruthy();
    expect(mocked.applyImport.mock.calls[0]?.[3]).toEqual(new Set([3]));
  });

  it('names a file problem', async () => {
    mocked.planImport.mockRejectedValue(new application.ImportFileError('columns', 'x'));
    await renderScreen(<DataCard />);
    await fireEvent.press(screen.getByTestId('import-choose'));
    expect(
      await screen.findByText('The file needs the columns type, wallet, currency and amount.'),
    ).toBeTruthy();
  });
});
