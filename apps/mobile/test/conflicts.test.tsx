import * as application from '@expense-planner/application';
import { translate } from '@expense-planner/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { ConflictBanner, ConflictReviewScreen } from '../src/sync/ConflictReview.tsx';
import { renderIn } from './helpers.tsx';

// EP-022 PR B: the review list and banner on Android, screens only. The use cases are tested
// in packages/application and against the local stack (packages/sync).
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  listConflicts: jest.fn(),
  resolveConflict: jest.fn(() => Promise.resolve()),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => {
      mockPush(...a);
    },
  },
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const WALLET = '00000000-0000-4000-8000-000000000001';
const TX = '00000000-0000-4000-8000-000000000002';

const view = (over: Partial<application.ConflictView> = {}): application.ConflictView => ({
  key: '000000000001',
  reason: 'conflict',
  code: 'VERSION_CONFLICT',
  kind: 'ledger',
  primary: {
    table: 'transactions',
    id: TX,
    synced: { id: TX, currency: 'SAR', amountMinor: 100, walletId: WALLET, status: 'posted' },
    mine: { id: TX, currency: 'SAR', amountMinor: 150, walletId: WALLET, status: 'posted' },
    fields: [{ field: 'amountMinor', fieldClass: 'ledger', synced: 100, mine: 150 }],
  },
  records: [],
  canUseMine: true,
  syncedVoided: false,
  setAsideAt: '2026-11-14T09:00:00.000Z',
  ...over,
});

function withRecords(v: application.ConflictView): application.ConflictView {
  return { ...v, records: [v.primary] };
}

function renderWith(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const session = {
    wallets: {
      list: () => Promise.resolve([{ id: WALLET, name: 'Cash' }]),
      listDeleted: () => Promise.resolve([]),
    },
    categories: { list: () => Promise.resolve([]) },
  };
  const active = { profile: { timeZone: 'Asia/Riyadh', locale: language }, session };
  const value = {
    app: { status: 'ready', deviceId: 'd', active },
    deps: { ids: { newId: () => 'k' } },
  } as unknown as AppContextValue;
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>{element}</AppContext>
    </QueryClientProvider>,
  );
}

describe('S17 changes to review (EP-022)', () => {
  it('shows both versions and applies "Use my version"', async () => {
    mocked.listConflicts.mockResolvedValue([withRecords(view())]);
    await renderWith(<ConflictReviewScreen />);
    expect(await screen.findByTestId('conflict-card', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByTestId('conflict-synced').props.children).toContain('1.00');
    expect(screen.getByTestId('conflict-mine').props.children).toContain('1.50');
    await fireEvent.press(screen.getByTestId('conflict-use-mine'));
    await waitFor(() =>
      expect(mocked.resolveConflict).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        '000000000001',
        'useMine',
      ),
    );
  });

  it('a refused new record offers Discard only; a voided synced copy offers Add as new', async () => {
    mocked.listConflicts.mockResolvedValue([
      withRecords(view({ key: 'a', kind: 'created', reason: 'rejected', canUseMine: false })),
      withRecords(view({ key: 'b', syncedVoided: true, canUseMine: false })),
    ]);
    await renderWith(<ConflictReviewScreen />);
    await screen.findAllByTestId('conflict-card');
    expect(screen.queryAllByTestId('conflict-use-mine')).toHaveLength(0);
    expect(screen.getByText(translate('en', 'conflict.discard'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('conflict-add-new'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/entry',
      params: { action: 'duplicate', type: 'transaction', id: TX, conflict: 'b' },
    });
  });

  it('reads in Arabic, and the banner shows only while something waits', async () => {
    mocked.listConflicts.mockResolvedValue([withRecords(view())]);
    await renderWith(<ConflictReviewScreen />, 'ar');
    expect(
      await screen.findByText(translate('ar', 'conflict.title'), {}, { timeout: 5000 }),
    ).toBeTruthy();
    await screen.findByTestId('conflict-card', {}, { timeout: 5000 });
    expect(screen.getByText(translate('ar', 'conflict.useMine'))).toBeTruthy();
  });

  it('the banner is hidden with nothing to review', async () => {
    mocked.listConflicts.mockResolvedValue([]);
    await renderWith(<ConflictBanner />);
    await waitFor(() => expect(mocked.listConflicts).toHaveBeenCalled());
    expect(screen.queryByTestId('conflict-banner')).toBeNull();
    mocked.listConflicts.mockResolvedValue([withRecords(view())]);
    await renderWith(<ConflictBanner />);
    expect(await screen.findByTestId('conflict-banner')).toBeTruthy();
  });
});
