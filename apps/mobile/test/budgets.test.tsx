import * as application from '@expense-planner/application';
import type { Budget } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { BudgetEditorScreen } from '../src/budgets/BudgetEditorScreen.tsx';
import { BudgetScreen } from '../src/budgets/BudgetScreen.tsx';
import { renderIn } from './helpers.tsx';
import { resetParams } from './routeParams.ts';

jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  budgetMonth: jest.fn(),
  currentMonth: () => '2026-11',
  // EP-040: S08's member budgets section, empty here.
  memberBudgetMonth: () => Promise.resolve({ cards: [], archived: [] }),
  openBudgetEditor: jest.fn(),
  saveBudget: jest.fn(),
}));
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => {
  const route = jest.requireActual<typeof import('./routeParams.ts')>('./routeParams.ts');
  return {
    useRouter: () => ({ push: mockPush, back: mockBack, setParams: route.setParams }),
    useLocalSearchParams: route.useLocalSearchParams,
  };
});
const mocked = jest.mocked(application);
afterEach(() => {
  jest.clearAllMocks();
  resetParams();
});

const budget: Budget = {
  id: 'b1',
  ownerId: 'p',
  createdAt: '2026-11-04T09:00:00.000Z',
  updatedAt: '2026-11-04T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  name: 'Food',
  currency: 'SAR',
  limitMinor: 100000,
  categoryIds: ['c1'],
  period: 'month',
  archivedAt: null,
};

const value: AppContextValue = {
  app: { status: 'ready', deviceId: 'd', active: { profile: {} as never, session: {} as never } },
  deps: {} as never,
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

describe('S08 budgets (EP-013)', () => {
  it('AT-05: shows 85% used and "Approaching the limit"; moves between months', async () => {
    mocked.budgetMonth.mockResolvedValue({
      month: '2026-11',
      unreadable: 0,
      period: { from: '2026-11-01', to: '2026-11-30' },
      cards: [
        {
          budget,
          spentMinor: 85000,
          grossMinor: 85000,
          refundsMinor: 0,
          remainingMinor: 15000,
          utilizationBp: 8500,
          status: 'approaching',
          nested: false,
          categoryNames: ['Food'],
          breakdown: [
            { categoryId: 's', name: 'Food › Coffee', direct: false, spentMinor: 60000 },
            { categoryId: 'f', name: 'Food', direct: true, spentMinor: 25000 },
          ],
        },
      ],
      totals: [{ currency: 'SAR', budgetedMinor: 100000, spentMinor: 85000, leftMinor: 15000 }],
      archived: [],
    });
    await renderScreen(<BudgetScreen />);
    expect(await screen.findByText('85% used')).toBeTruthy();
    expect(screen.getByText('Approaching the limit')).toBeTruthy();
    expect(screen.getByText('November 2026')).toBeTruthy();
    expect(screen.getByTestId('budget-breakdown-Food')).toBeTruthy();
    expect(screen.getByText('Food › Coffee')).toBeTruthy();
    expect(screen.getByText('Food (directly)')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Next month'));
    await waitFor(() =>
      expect(mocked.budgetMonth).toHaveBeenLastCalledWith(expect.anything(), '2026-12'),
    );
    await fireEvent.press(await screen.findByTestId('budget-edit-Food'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/budget-edit', params: { id: 'b1' } });
  });

  it('shows the empty state in Arabic', async () => {
    mocked.budgetMonth.mockResolvedValue({
      month: '2026-11',
      unreadable: 0,
      period: { from: '2026-11-01', to: '2026-11-30' },
      cards: [],
      totals: [],
      archived: [],
    });
    await renderScreen(<BudgetScreen />, 'ar');
    expect(await screen.findByText(/لا توجد ميزانيات بعد/)).toBeTruthy();
  });
});

describe('S09 budget editor (EP-013)', () => {
  it('shows the overlap warning and a taken-category error, then saves', async () => {
    mocked.openBudgetEditor.mockResolvedValue({
      budget: null,
      categories: [
        {
          category: {
            id: 'c1',
            parentId: null,
            archivedAt: null,
            name: 'Food',
            seedKey: null,
            icon: null,
            color: null,
          } as never,
          name: 'Food',
          mainId: 'c1',
          fullName: 'Food',
        },
      ],
      currencies: ['SAR'],
      others: [budget],
      form: { name: '', amount: '', currency: 'SAR', categoryIds: [] },
    });
    mocked.saveBudget.mockRejectedValueOnce(new application.BudgetError('taken', 'taken'));
    mocked.saveBudget.mockResolvedValueOnce(budget);
    await renderScreen(<BudgetEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('budget-name'), 'Again');
    await fireEvent.changeText(screen.getByTestId('budget-amount'), '10');
    // D2: the categories are ticked in the tree picker's sheet.
    await fireEvent.press(screen.getByTestId('budget-categories'));
    await fireEvent.press(await screen.findByTestId('tree-c1'));
    expect(screen.getByTestId('tree-c1').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByTestId('budget-categories-done'));
    expect(screen.getByLabelText('Remove Food')).toBeTruthy();
    expect(screen.getByText(/Overlaps with Food/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('budget-save'));
    expect(
      await screen.findByText('One of these categories already has an active budget.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('budget-save'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});
