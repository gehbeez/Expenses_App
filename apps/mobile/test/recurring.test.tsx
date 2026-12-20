import * as application from '@expense-planner/application';
import type { RecurringSchedule } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { CatchUpProvider, RecurringNotice } from '../src/recurring/CatchUp.tsx';
import { RecurringScreen } from '../src/recurring/RecurringScreen.tsx';
import { RuleEditorScreen } from '../src/recurring/RuleEditorScreen.tsx';
import { renderIn } from './helpers.tsx';

jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  recurringRuleList: jest.fn(),
  pendingOccurrenceList: jest.fn(),
  upcomingOccurrences: jest.fn(),
  openRecurringEditor: jest.fn(),
  saveRecurringRule: jest.fn(),
  setRuleAsset: jest.fn(),
  skipOccurrence: jest.fn(),
  catchUpRecurring: jest.fn(),
}));
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { timeZone: 'Asia/Riyadh', locale: 'en' } as never, session: {} as never },
  },
  deps: { ids: { newId: () => 'key' } } as never,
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

const schedule: RecurringSchedule = {
  frequency: 'monthly',
  interval: 1,
  weekdays: [],
  dayOfMonth: 1,
  month: null,
  anchorDate: '2026-11-01',
  localTime: '09:00',
  end: { kind: 'none' },
};
const labels = {
  walletName: 'Cash',
  destinationName: null,
  categoryName: 'Housing',
  currency: 'SAR',
  crossCurrency: false,
};
const defaults = {
  type: 'expense',
  amountMinor: 300000,
  walletId: 'w1',
  destinationWalletId: null,
  destinationAmountMinor: null,
  categoryId: 'c1',
  priority: null,
  note: null,
  excludeFromBalance: false,
  feeMinor: null,
};

describe('S20 recurring transactions (EP-018)', () => {
  it('lists rules with their schedule, and a waiting date opens S04 to confirm', async () => {
    mocked.recurringRuleList.mockResolvedValue([
      {
        ...labels,
        rule: { id: 'r1', title: 'Rent', postingMode: 'confirm' },
        version: { defaults, schedule },
        status: 'active',
        next: '2026-12-01',
        last: '2026-11-01',
        remaining: null,
        pending: 1,
      } as never,
    ]);
    mocked.pendingOccurrenceList.mockResolvedValue([
      {
        ...labels,
        occurrence: { id: 'o1', scheduledDate: '2026-11-01' },
        ruleId: 'r1',
        title: 'Rent',
        type: 'expense',
        amountMinor: 300000,
        due: true,
        blockedReason: 'walletUnavailable',
      } as never,
    ]);
    await renderScreen(<RecurringScreen />);
    expect(await screen.findByTestId('rule-Rent')).toBeTruthy();
    expect(screen.getByText('Every month on day 1, at 09:00')).toBeTruthy();
    expect(screen.getByTestId('rule-status-Rent')).toHaveTextContent(
      'Active · Ask me first · Waiting: 1',
    );
    expect(
      screen.getByText("This rule's wallet is archived or deleted. Choose a wallet to confirm."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('review-Rent-2026-11-01'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/entry',
      params: { action: 'occurrence', id: 'o1' },
    });
    await fireEvent.press(screen.getByTestId('rule-Rent'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/recurring-rule', params: { id: 'r1' } });
  });

  it('Upcoming shows expected totals', async () => {
    mocked.recurringRuleList.mockResolvedValue([]);
    mocked.pendingOccurrenceList.mockResolvedValue([]);
    mocked.upcomingOccurrences.mockResolvedValue({
      from: '2026-11-04',
      to: '2026-11-10',
      overdue: [],
      items: [
        {
          ...labels,
          ruleId: 'r1',
          title: 'Rent',
          date: '2026-11-05',
          type: 'expense',
          amountMinor: 300000,
          postingMode: 'automatic',
          pending: null,
        },
      ],
      totals: [{ currency: 'SAR', incomeMinor: 0, expenseMinor: 300000 }],
    } as never);
    await renderScreen(<RecurringScreen />);
    expect(await screen.findByTestId('rules-empty')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('rec-tab-upcoming'));
    expect(await screen.findByTestId('upcoming-Rent-2026-11-05')).toBeTruthy();
    expect(screen.getByTestId('expected-expense-SAR')).toHaveTextContent(/3,000\.00/);
    expect(screen.getByText('Recorded automatically')).toBeTruthy();
    expect(mocked.upcomingOccurrences).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      days: 7,
    });
  });

  it('the editor saves a weekly rule and opens it', async () => {
    const form = application.emptyRecurringForm('2026-11-04', 'w1');
    mocked.openRecurringEditor.mockResolvedValue({
      rule: null,
      today: '2026-11-04',
      wallets: [{ id: 'w1', name: 'Cash', type: 'cash', currency: 'SAR', archivedAt: null }],
      categories: {
        expense: [
          {
            category: {
              id: 'c1',
              name: 'Housing',
              seedKey: null,
              parentId: null,
              icon: null,
              color: null,
              archivedAt: null,
            },
            name: 'Housing',
            mainId: 'c1',
            fullName: 'Housing',
          },
        ],
        income: [],
      },
      sourceTemplateId: null,
      form,
      assets: [],
      assetId: null,
    } as never);
    mocked.saveRecurringRule.mockResolvedValue({ id: 'r9' } as never);
    mocked.setRuleAsset.mockResolvedValue(false);
    await renderScreen(<RuleEditorScreen params={{}} />);
    await fireEvent.changeText(await screen.findByTestId('rec-title'), 'Gym');
    await fireEvent.changeText(screen.getByTestId('rec-amount'), '45');
    await fireEvent.press(screen.getByTestId('rec-category'));
    await fireEvent.press(screen.getByTestId('tree-c1'));
    await fireEvent.press(screen.getByTestId('rec-frequency-weekly'));
    // The start date (a Wednesday) is checked; Friday is added.
    expect(screen.getByTestId('rec-weekday-3')).toBeChecked();
    await fireEvent.press(screen.getByTestId('rec-weekday-5'));
    await fireEvent.press(screen.getByTestId('rec-save'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mocked.saveRecurringRule.mock.calls[0]?.[3]).toMatchObject({
      title: 'Gym',
      amount: '45',
      categoryId: 'c1',
      frequency: 'weekly',
      weekdays: [3, 5],
      postingMode: 'confirm',
    });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/recurring-rule', params: { id: 'r9' } });
  });

  it('is translated in Arabic', async () => {
    mocked.recurringRuleList.mockResolvedValue([]);
    mocked.pendingOccurrenceList.mockResolvedValue([]);
    await renderScreen(<RecurringScreen />, 'ar');
    expect(await screen.findByRole('header', { name: 'المعاملات المتكررة' })).toBeTruthy();
    expect(await screen.findByTestId('rules-empty')).toHaveTextContent(/لا توجد قواعد متكررة بعد/);
  });
});

describe('catch-up notice on S02 (D8, D9)', () => {
  it('shows what the catch-up did, links to S20 and can be dismissed', async () => {
    mocked.catchUpRecurring.mockResolvedValue({ rules: [], posted: 3, pending: 2 });
    await renderScreen(
      <CatchUpProvider>
        <RecurringNotice />
      </CatchUpProvider>,
    );
    expect(
      await screen.findByText('Recurring entries. Recorded: 3. Waiting for you: 2.'),
    ).toBeTruthy();
    expect(mocked.catchUpRecurring).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('recurring-notice-dismiss'));
    expect(screen.queryByTestId('recurring-notice')).toBeNull();
  });

  it('runs again every 5 minutes, and shows nothing when nothing happened', async () => {
    jest.useFakeTimers();
    try {
      mocked.catchUpRecurring.mockResolvedValue({ rules: [], posted: 0, pending: 0 });
      await renderScreen(
        <CatchUpProvider>
          <RecurringNotice />
        </CatchUpProvider>,
      );
      await act(() => {
        jest.advanceTimersByTime(5 * 60 * 1000);
        return Promise.resolve();
      });
      expect(mocked.catchUpRecurring).toHaveBeenCalledTimes(2);
      expect(screen.queryByTestId('recurring-notice')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
