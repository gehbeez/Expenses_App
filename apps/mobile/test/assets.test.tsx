import * as application from '@expense-planner/application';
import type { Asset } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { AssetDetailScreen, AssetEditorScreen, AssetsScreen } from '../src/assets/AssetScreens.tsx';
import { renderIn } from './helpers.tsx';

// EP-042 part 1 (ADR-019, ADR-023): the S33 screens on Android. The use cases are tested in
// packages/application (assets.test.ts).
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  assetsView: jest.fn(),
  assetDetail: jest.fn(),
  openAssetEditor: jest.fn(),
  saveAsset: jest.fn(),
  disposeAsset: jest.fn(),
  reopenAsset: jest.fn(),
  sellAsset: jest.fn(),
  saveAssetDamage: jest.fn(),
}));
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const asset = (changes: Partial<Asset> = {}): Asset => ({
  ownerId: 'p',
  createdAt: '2026-12-17T09:00:00.000Z',
  updatedAt: '2026-12-17T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  id: 'a1',
  occurredAt: '2026-12-01T09:00:00.000Z',
  occurredLocalDate: '2026-12-01',
  occurredTz: 'Asia/Riyadh',
  name: 'Car',
  kind: 'vehicle',
  currency: 'SAR',
  valueMinor: 20000,
  ownershipBasisPoints: 5000,
  walletId: 'w1',
  movementId: 'm1',
  paidMinor: 21000,
  note: null,
  disposal: null,
  pastDisposals: [],
  status: 'posted',
  ...changes,
});
const figures = (changes: Partial<application.AssetSummary['figures']> = {}) => ({
  state: 'active' as const,
  valueMinor: 20000,
  valuedOn: '2026-12-01',
  basisPoints: 5000,
  shareMinor: 10000,
  paidMinor: 21000,
  proceedsMinor: null,
  gainMinor: null,
  valuedBy: 'acquisition' as const,
  valuationMinor: null,
  depreciatedValueMinor: null,
  depreciationMinor: null,
  coOwners: new Map<string, number>(),
  costBasis: { known: true as const, costMinor: 21000 },
  remainingCostMinor: 21000,
  partSales: [],
  realizedGainMinor: null,
  unrealizedGainMinor: -11000,
  ownershipProblem: null,
  ...changes,
});
const detail = (changes: Partial<application.AssetDetail> = {}): application.AssetDetail => ({
  asset: asset(),
  figures: figures(),
  valuations: [],
  ownership: [],
  linked: [],
  movements: [],
  walletName: 'Cash',
  saleWalletName: null,
  canDelete: false,
  financed: null,
  damage: [],
  coOwners: [],
  coOwnerRows: [],
  operating: [],
  saleWallets: [],
  coOwnerChoices: [],
  ...changes,
});

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: {
      profile: { timeZone: 'Asia/Riyadh' } as never,
      session: {
        wallets: { list: () => Promise.resolve([]) },
        attachments: { listFor: () => Promise.resolve([]) },
      } as never,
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

describe('EP-042: S33 assets on Android', () => {
  it('shows one action while there is no asset', async () => {
    mocked.assetsView.mockResolvedValue({ active: [], disposed: [], totals: [] });
    await renderWith(<AssetsScreen />);
    expect(await screen.findByTestId('assets-empty')).toBeTruthy();
    expect(screen.getAllByTestId('asset-add')).toHaveLength(1);
  });

  it.each(['en', 'ar'] as const)(
    'lists active assets with totals, and sold ones behind a toggle (%s)',
    async (language) => {
      mocked.assetsView.mockResolvedValue({
        active: [{ asset: asset(), figures: figures() }],
        disposed: [
          {
            asset: asset({
              id: 'a2',
              name: 'Boat',
              disposal: {
                kind: 'closed',
                occurredAt: '2026-12-10T09:00:00.000Z',
                occurredLocalDate: '2026-12-10',
                occurredTz: 'Asia/Riyadh',
                walletId: null,
                movementId: null,
                proceedsMinor: null,
                note: null,
                recordedAt: '2026-12-10T09:00:00.000Z',
              },
            }),
            figures: figures({ state: 'closed' }),
          },
        ],
        totals: [{ currency: 'SAR', valueMinor: 20000, shareMinor: 10000, count: 1 }],
      });
      await renderWith(<AssetsScreen />, language);
      expect(await screen.findByTestId('asset-row-Car')).toBeTruthy();
      expect(screen.getAllByTestId('asset-total')).toHaveLength(1);
      expect(screen.queryByTestId('asset-row-Boat')).toBeNull();
      await fireEvent.press(screen.getByTestId('assets-disposed'));
      expect(screen.getByTestId('asset-row-Boat')).toBeTruthy();
    },
  );

  it('shows figures and a gain that is not income, and no Delete for a cash asset', async () => {
    mocked.assetDetail.mockResolvedValue(
      detail({
        asset: asset({
          disposal: {
            kind: 'sold',
            occurredAt: '2026-12-10T09:00:00.000Z',
            occurredLocalDate: '2026-12-10',
            occurredTz: 'Asia/Riyadh',
            walletId: 'w1',
            movementId: 'm2',
            proceedsMinor: 23000,
            note: null,
            recordedAt: '2026-12-10T09:00:00.000Z',
          },
        }),
        figures: figures({
          state: 'sold',
          proceedsMinor: 23000,
          gainMinor: 2000,
          realizedGainMinor: 2000,
          unrealizedGainMinor: null,
        }),
        saleWalletName: 'Cash',
      }),
    );
    mocked.reopenAsset.mockResolvedValue(asset());
    await renderWith(<AssetDetailScreen id="a1" />);
    expect(await screen.findByTestId('asset-gain')).toBeTruthy();
    expect(screen.getByTestId('asset-gain').props.children).toContain('Realized gain');
    expect(screen.getByText(/never income or expense/)).toBeTruthy();
    expect(screen.queryByTestId('asset-delete')).toBeNull();
    expect(screen.getByTestId('asset-reopen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('asset-reopen'));
    await waitFor(() => expect(mocked.reopenAsset).toHaveBeenCalledTimes(1));
  });

  it('closes an asset with no cash from the sell form', async () => {
    mocked.assetDetail.mockResolvedValue(
      detail({
        asset: asset({ walletId: null, movementId: null, paidMinor: null }),
        canDelete: true,
      }),
    );
    mocked.disposeAsset.mockResolvedValue(asset());
    await renderWith(<AssetDetailScreen id="a1" />);
    expect(await screen.findByTestId('asset-delete')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('asset-sell'));
    await fireEvent.press(await screen.findByText('Lost or written off'));
    await fireEvent.press(screen.getByTestId('asset-sell-confirm'));
    await waitFor(() => expect(mocked.disposeAsset).toHaveBeenCalledTimes(1));
    expect(mocked.disposeAsset.mock.calls[0]![5]).toMatchObject({ kind: 'closed' });
  });

  it.each(['en', 'ar'] as const)(
    'sells part of the share with selling costs, showing the net first (%s)',
    async (language) => {
      const cash = { id: 'w1', name: 'Cash', currency: 'SAR' } as never;
      mocked.assetDetail.mockResolvedValue(detail({ saleWallets: [cash] }));
      mocked.sellAsset.mockResolvedValue(asset());
      await renderWith(<AssetDetailScreen id="a1" />, language);
      await fireEvent.press(await screen.findByTestId('asset-sell'));
      await fireEvent.press(screen.getByText(language === 'en' ? 'Part of it' : 'جزء منها'));
      await fireEvent.changeText(screen.getByTestId('asset-sale-percent'), '10');
      await fireEvent.press(screen.getByText('Cash'));
      await fireEvent.changeText(screen.getByTestId('asset-proceeds-input'), '50');
      await fireEvent.changeText(screen.getByTestId('asset-costs-input'), '5');
      expect(await screen.findByTestId('asset-sale-net')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('asset-sell-confirm'));
      await waitFor(() => expect(mocked.sellAsset).toHaveBeenCalledTimes(1));
      expect(mocked.sellAsset.mock.calls[0]![6]).toMatchObject({
        portion: 'part',
        percentSold: '10',
        gross: '50',
        sellingCosts: '5',
      });
    },
  );

  it('shows "Cost basis unavailable" and records damage that posts nothing', async () => {
    mocked.assetDetail.mockResolvedValue(
      detail({
        asset: asset({ walletId: null, movementId: null, paidMinor: null }),
        figures: figures({
          paidMinor: null,
          costBasis: { known: false },
          remainingCostMinor: null,
          unrealizedGainMinor: null,
        }),
      }),
    );
    mocked.saveAssetDamage.mockResolvedValue({} as never);
    await renderWith(<AssetDetailScreen id="a1" />);
    expect((await screen.findByTestId('asset-cost')).props.children).toContain(
      'Cost basis unavailable',
    );
    expect(screen.getByTestId('asset-unrealized').props.children).toContain(
      'Cost basis unavailable',
    );
    await fireEvent.press(screen.getByTestId('asset-damage-add'));
    await fireEvent.changeText(screen.getByTestId('asset-damage-description'), 'Dent');
    await fireEvent.press(screen.getByTestId('asset-damage-save'));
    await waitFor(() => expect(mocked.saveAssetDamage).toHaveBeenCalledTimes(1));
    expect(mocked.saveAssetDamage.mock.calls[0]![5]).toMatchObject({ description: 'Dent' });
  });

  it('saves a new asset with the ids the form opened with, then opens it', async () => {
    mocked.openAssetEditor.mockResolvedValue({
      asset: null,
      assetId: 'new-asset',
      newMovementId: 'new-movement',
      occurredTz: 'Asia/Riyadh',
      today: '2026-12-17',
      currencies: ['SAR'],
      wallets: [],
      cashLocked: false,
      firstRowDate: null,
      form: {
        name: '',
        kind: 'other',
        currency: 'SAR',
        value: '',
        ownership: '100',
        date: '2026-12-17',
        note: '',
        acquisition: 'owned',
        walletId: '',
        paid: '',
        totalCost: '',
        historicalCost: '',
        depreciate: false,
        depreciationStart: '',
        lifeYears: '',
        residual: '',
      },
    } as never);
    mocked.saveAsset.mockResolvedValue(asset({ id: 'new-asset' }));
    await renderWith(<AssetEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('asset-name'), 'Land');
    await fireEvent.changeText(screen.getByTestId('asset-value-input'), '5000');
    await fireEvent.press(screen.getByTestId('asset-save'));
    await waitFor(() => expect(mocked.saveAsset).toHaveBeenCalledTimes(1));
    const [, , editor, form] = mocked.saveAsset.mock.calls[0]!;
    expect(editor.assetId).toBe('new-asset');
    expect(form).toMatchObject({ name: 'Land', value: '5000', acquisition: 'owned' });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/asset', params: { id: 'new-asset' } });
  });
});
