import * as application from '@expense-planner/application';
import type { Wallet } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { DebtEditorScreen } from '../src/debts/DebtScreens.tsx';
import { EventEditorScreen } from '../src/events/EventScreens.tsx';
import { GoalEditorScreen } from '../src/goals/GoalScreens.tsx';
import { PersonEditorScreen } from '../src/people/PeopleScreens.tsx';
import { TransactionEditorScreen } from '../src/transactions/TransactionEditorScreen.tsx';
import { renderIn } from './helpers.tsx';

/**
 * EP-109: a new record's form keeps what was typed, and the ids it opened with, when a background
 * change (a sync pull, the recurring catch-up) reads its editor again. Each editor makes fresh
 * ids for a new record on every read, as the real ones do.
 */
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  openGoalEditor: jest.fn(),
  saveGoal: jest.fn(),
  openEventEditor: jest.fn(),
  saveEvent: jest.fn(),
  savePerson: jest.fn(),
  debtEditor: jest.fn(),
  saveDebt: jest.fn(),
  openTransactionEditor: jest.fn(),
  saveTransaction: jest.fn(),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

const mocked = jest.mocked(application);
let ids = 0;
const newId = () => `id-${++ids}`;
beforeEach(() => {
  ids = 0;
});
afterEach(() => jest.clearAllMocks());

const meta = {
  ownerId: 'p',
  createdAt: '2026-12-07T09:00:00.000Z',
  updatedAt: '2026-12-07T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};
const wallet = (id: string, name: string): Wallet =>
  ({ ...meta, id, name, currency: 'SAR', archivedAt: null, sortOrder: 0 }) as unknown as Wallet;

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: {
      profile: { timeZone: 'Asia/Riyadh', baseCurrency: 'SAR' } as never,
      // EP-040: the person form reads who is marked "This is me".
      session: { household: { selfPersonId: () => Promise.resolve(null) } } as never,
    },
  },
  deps: { ids: { newId } } as never,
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

async function renderForm(element: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await renderIn(
    'en',
    <QueryClientProvider client={client}>
      <AppContext value={value}>{element}</AppContext>
    </QueryClientProvider>,
  );
  return client;
}

/** What a sync pull does to the screens: every query is read again (EP-021, ALL_ENTITIES). */
async function backgroundRefresh(client: QueryClient, reads: jest.Mock) {
  const before = reads.mock.calls.length;
  await act(async () => {
    await client.invalidateQueries();
  });
  await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(before));
  // The new read has landed in what the form shows.
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await settled();
}

/** Lets React commit what the finished read changed. */
async function settled() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('EP-109: new-record forms keep what was typed through a background refresh', () => {
  it('goal (S28)', async () => {
    mocked.openGoalEditor.mockImplementation(() =>
      Promise.resolve({
        goal: null,
        currencies: ['SAR'],
        wallets: [],
        form: {
          name: '',
          amount: '',
          currency: 'SAR',
          targetDate: '',
          source: 'manual',
          walletIds: [],
        },
      }),
    );
    mocked.saveGoal.mockResolvedValue({ id: 'id-1' } as never);
    const client = await renderForm(<GoalEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('goal-name'), 'Trip');
    await fireEvent.changeText(screen.getByTestId('goal-amount'), '5000');
    await backgroundRefresh(client, mocked.openGoalEditor);

    expect(screen.getByTestId('goal-name')).toHaveProp('value', 'Trip');
    await fireEvent.press(screen.getByTestId('goal-save'));
    await waitFor(() => expect(mocked.saveGoal).toHaveBeenCalledTimes(1));
    expect(mocked.saveGoal.mock.calls[0]![2]).toMatchObject({ id: 'id-1' });
    expect(mocked.saveGoal.mock.calls[0]![3]).toMatchObject({ name: 'Trip', amount: '5000' });
  });

  it('event (S29)', async () => {
    mocked.openEventEditor.mockImplementation(() =>
      Promise.resolve({
        event: null,
        people: [],
        currencies: ['SAR'],
        form: {
          name: '',
          startDate: '2026-12-07',
          endDate: '',
          note: '',
          budget: '',
          budgetCurrency: 'SAR',
          participantIds: [],
        },
      }),
    );
    mocked.saveEvent.mockResolvedValue({ id: 'id-1' } as never);
    const client = await renderForm(<EventEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('event-name'), 'Wedding');
    await backgroundRefresh(client, mocked.openEventEditor);

    expect(screen.getByTestId('event-name')).toHaveProp('value', 'Wedding');
    await fireEvent.press(screen.getByTestId('event-save'));
    await waitFor(() => expect(mocked.saveEvent).toHaveBeenCalledTimes(1));
    expect(mocked.saveEvent.mock.calls[0]![2]).toMatchObject({ id: 'id-1' });
    expect(mocked.saveEvent.mock.calls[0]![3]).toMatchObject({ name: 'Wedding' });
  });

  it('person (S14)', async () => {
    mocked.savePerson.mockResolvedValue({ id: 'id-1' } as never);
    const client = await renderForm(<PersonEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('person-name'), 'Sara');
    // The person form reads no editor of its own; its id comes from its query.
    const before = ids;
    await act(async () => {
      await client.invalidateQueries();
    });
    await waitFor(() => expect(ids).toBeGreaterThan(before));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await settled();

    expect(screen.getByTestId('person-name')).toHaveProp('value', 'Sara');
    await fireEvent.press(screen.getByTestId('person-save'));
    await waitFor(() => expect(mocked.savePerson).toHaveBeenCalledTimes(1));
    expect(mocked.savePerson.mock.calls[0]![2]).toMatchObject({ id: 'id-1' });
    expect(mocked.savePerson.mock.calls[0]![3]).toMatchObject({ name: 'Sara' });
  });

  it('debt (S15)', async () => {
    let reads = 0;
    mocked.debtEditor.mockImplementation(() =>
      Promise.resolve({
        mode: 'create',
        debtId: newId(),
        movementId: newId(),
        editing: null,
        timeZone: 'Asia/Riyadh',
        // The second read renames the wallet, so the test can see it has landed on screen.
        wallets: [wallet('w1', ++reads === 1 ? 'Cash' : 'Cash box')],
        people: [],
        currencies: ['SAR'],
        hasSchedule: false,
        initial: {
          direction: 'receivable',
          personId: '',
          counterpartyName: '',
          amount: '',
          currency: 'SAR',
          walletId: '',
          localDateTime: '2026-12-07T09:00',
          dueDate: '',
          reminderDaysBefore: null,
          overdueReminder: false,
          note: '',
        },
      } as never),
    );
    mocked.saveDebt.mockResolvedValue({ id: 'id-1' } as never);
    const client = await renderForm(
      <DebtEditorScreen id={null} personId={null} direction={null} />,
    );
    await fireEvent.changeText(await screen.findByTestId('debt-name'), 'Ali');
    await fireEvent.changeText(screen.getByTestId('debt-amount'), '200');
    await backgroundRefresh(client, mocked.debtEditor);
    expect(await screen.findByText(/Cash box/)).toBeTruthy();

    expect(screen.getByTestId('debt-name')).toHaveProp('value', 'Ali');
    await fireEvent.press(screen.getByTestId('debt-save'));
    await waitFor(() => expect(mocked.saveDebt).toHaveBeenCalledTimes(1));
    expect(mocked.saveDebt.mock.calls[0]![2]).toMatchObject({ debtId: 'id-1', movementId: 'id-2' });
    expect(mocked.saveDebt.mock.calls[0]![3]).toMatchObject({ amount: '200' });
  });

  it('transaction (S04)', async () => {
    let reads = 0;
    mocked.openTransactionEditor.mockImplementation(() =>
      Promise.resolve({
        mode: 'create',
        editing: null,
        ids: { transaction: newId(), transfer: newId(), fee: newId() },
        timeZone: 'Asia/Riyadh',
        // The second read renames the wallet, so the test can see it has landed on screen.
        wallets: [wallet('w1', ++reads === 1 ? 'Cash' : 'Cash box')],
        categories: { expense: [], income: [] },
        recentCategoryIds: { expense: [], income: [] },
        feeCategoryId: 'fees',
        prefilledLocalDateTime: '2026-12-07T09:00',
        occurrence: null,
        conflictKey: null,
        template: null,
        form: {
          type: 'expense',
          amount: '',
          walletId: 'w1',
          destinationWalletId: '',
          destinationAmount: '',
          categoryId: 'c1',
          localDateTime: '2026-12-07T09:00',
          priority: null,
          note: '',
          fee: '',
          excludeFromBalance: false,
        },
      } as never),
    );
    mocked.saveTransaction.mockResolvedValue({ type: 'transaction', id: 'id-1' } as never);
    const client = await renderForm(<TransactionEditorScreen request={{ action: 'create' }} />);
    await fireEvent.changeText(await screen.findByTestId('tx-amount'), '45');
    await fireEvent.changeText(screen.getByTestId('tx-note'), 'Lunch');
    await backgroundRefresh(client, mocked.openTransactionEditor);
    expect(await screen.findByText(/Cash box/)).toBeTruthy();

    expect(screen.getByTestId('tx-note')).toHaveProp('value', 'Lunch');
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() => expect(mocked.saveTransaction).toHaveBeenCalledTimes(1));
    expect(mocked.saveTransaction.mock.calls[0]![2]).toMatchObject({
      ids: { transaction: 'id-1', transfer: 'id-2', fee: 'id-3' },
    });
    expect(mocked.saveTransaction.mock.calls[0]![3]).toMatchObject({ amount: '45', note: 'Lunch' });
  });
});
