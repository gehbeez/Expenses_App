import * as application from '@expense-planner/application';
import type { Goal, Wallet } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { GoalDetailScreen, GoalEditorScreen, GoalsScreen } from '../src/goals/GoalScreens.tsx';
import { renderIn } from './helpers.tsx';

// EP-095: the S28 screens on Android. The use cases are tested in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  goalsView: jest.fn(),
  goalDetail: jest.fn(),
  openGoalEditor: jest.fn(),
  saveGoal: jest.fn(),
  addGoalEntry: jest.fn(),
}));
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn() }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const meta = {
  ownerId: 'p',
  createdAt: '2026-11-19T09:00:00.000Z',
  updatedAt: '2026-11-19T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};
const goal = (changes: Partial<Goal> = {}): Goal => ({
  ...meta,
  id: 'g1',
  name: 'Trip',
  currency: 'SAR',
  targetMinor: 500000,
  targetDate: '2027-06-30',
  source: 'wallets',
  walletIds: ['w1'],
  completedAt: null,
  ...changes,
});
const wallet = (id: string, name: string): Wallet =>
  ({ ...meta, id, name, currency: 'SAR', archivedAt: null, sortOrder: 0 }) as unknown as Wallet;
const summary = (g: Goal, savedMinor: number): application.GoalSummary => ({
  goal: g,
  progress: {
    savedMinor,
    targetMinor: g.targetMinor,
    percent: Math.floor((Math.max(0, savedMinor) * 100) / g.targetMinor),
    leftMinor: Math.max(0, g.targetMinor - Math.max(0, savedMinor)),
    reached: savedMinor >= g.targetMinor,
  },
  need: { kind: 'perMonth', amountMinor: 25000, months: 8 },
  wallets: [],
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

describe('EP-095: savings goals on Android', () => {
  it('shows one action while there is no goal', async () => {
    mocked.goalsView.mockResolvedValue({ active: [], completed: [] });
    await renderWith(<GoalsScreen />);
    expect(await screen.findByTestId('goals-empty')).toBeTruthy();
    expect(screen.getAllByTestId('goal-add')).toHaveLength(1);
  });

  it('lists active goals with their progress', async () => {
    mocked.goalsView.mockResolvedValue({ active: [summary(goal(), 300000)], completed: [] });
    await renderWith(<GoalsScreen />);
    expect(await screen.findByText('Trip')).toBeTruthy();
    expect(screen.getByTestId('goal-percent')).toHaveTextContent('60%');
    expect(screen.getByTestId('goal-status')).toHaveTextContent(/2,000\.00/);
  });

  it('the form offers only free wallets, names the goal holding another, and saves', async () => {
    mocked.openGoalEditor.mockResolvedValue({
      goal: null,
      currencies: ['SAR'],
      wallets: [
        { wallet: wallet('w1', 'Trip wallet'), balanceMinor: 100, usedBy: null },
        { wallet: wallet('w2', 'Cash'), balanceMinor: 200, usedBy: 'Car' },
      ],
      form: {
        name: '',
        amount: '',
        currency: 'SAR',
        targetDate: '',
        source: 'wallets',
        walletIds: [],
      },
    });
    mocked.saveGoal.mockResolvedValue(goal());
    await renderWith(<GoalEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('goal-name'), 'Trip');
    await fireEvent.changeText(screen.getByTestId('goal-amount'), '5000');
    expect(screen.queryByText(/Cash ·/)).toBeNull();
    expect(screen.getByTestId('goal-wallet-taken')).toHaveTextContent('Cash: Used by the goal Car');
    await fireEvent.press(screen.getByText(/Trip wallet/));
    await fireEvent.press(screen.getByTestId('goal-save'));
    await waitFor(() => expect(mocked.saveGoal).toHaveBeenCalled());
    expect(mocked.saveGoal.mock.calls[0]![3]).toMatchObject({
      name: 'Trip',
      amount: '5000',
      walletIds: ['w1'],
    });
  });

  it('a goal set aside by hand records an entry that moves nothing', async () => {
    const manual = goal({ source: 'manual', walletIds: [], targetDate: null });
    mocked.goalDetail.mockResolvedValue({ ...summary(manual, 0), entries: [] });
    mocked.addGoalEntry.mockResolvedValue({} as never);
    await renderWith(<GoalDetailScreen id="g1" />);
    expect(
      await screen.findByText(
        'This only notes it for the goal. No money moves and no balance changes.',
      ),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('goal-entry-amount'), '400');
    await fireEvent.press(screen.getByTestId('goal-entry-save'));
    await waitFor(() => expect(mocked.addGoalEntry).toHaveBeenCalled());
    expect(mocked.addGoalEntry.mock.calls[0]![4]).toMatchObject({
      direction: 'add',
      amount: '400',
    });
  });

  it('Arabic labels', async () => {
    mocked.goalsView.mockResolvedValue({ active: [summary(goal(), 300000)], completed: [] });
    await renderWith(<GoalsScreen />, 'ar');
    expect(await screen.findByText('أهداف الادخار')).toBeTruthy();
    expect(await screen.findByTestId('goal-status')).toHaveTextContent(/^متبقٍ /);
  });
});
