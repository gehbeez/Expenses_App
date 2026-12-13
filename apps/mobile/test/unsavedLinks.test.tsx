import * as application from '@expense-planner/application';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { ToastProvider } from '../src/components/Toast.tsx';
import { UnsavedLinksNotice, keepUnsavedLinks } from '../src/transactions/UnsavedLinksNotice.tsx';
import { renderIn } from './helpers.tsx';

// EP-115 (F2): S05 names the details S04 could not save after the transaction was saved, and
// Try again writes only them.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  retryTransactionLinks: jest.fn(),
}));
const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { id: 'p' } as never, session: {} as never },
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

function renderNotice(id: string, language: 'en' | 'ar' = 'en') {
  return renderIn(
    language,
    <QueryClientProvider client={new QueryClient()}>
      <AppContext value={value}>
        <ToastProvider>
          <UnsavedLinksNotice transactionId={id} />
        </ToastProvider>
      </AppContext>
    </QueryClientProvider>,
  );
}

const unsaved: application.UnsavedLinks = {
  parts: ['tags', 'event'],
  links: { tagIds: ['g1'], eventId: 'e1' },
};

test('shows nothing when every detail was saved', async () => {
  await renderNotice('t0');
  expect(screen.queryByTestId('unsaved-links')).toBeNull();
});

test('names what was not saved; Try again saves only that, then the notice goes', async () => {
  keepUnsavedLinks('p', 't1', unsaved);
  mocked.retryTransactionLinks.mockResolvedValue(null);
  await renderNotice('t1');
  expect(screen.getByTestId('unsaved-links')).toHaveTextContent(
    'The transaction is saved, but some of its details are not: tags, event.',
  );
  await fireEvent.press(screen.getByTestId('unsaved-links-retry'));
  await waitFor(() => expect(screen.queryByTestId('unsaved-links')).toBeNull());
  expect(mocked.retryTransactionLinks).toHaveBeenCalledWith(
    value.deps,
    expect.anything(),
    't1',
    unsaved,
  );
});

test('a retry that still fails says so and keeps what is left, in Arabic too', async () => {
  keepUnsavedLinks('p', 't2', unsaved);
  mocked.retryTransactionLinks.mockResolvedValue({ parts: ['event'], links: { eventId: 'e1' } });
  await renderNotice('t2', 'ar');
  expect(screen.getByTestId('unsaved-links')).toHaveTextContent(
    'حُفظت المعاملة، لكن لم تُحفظ بعض تفاصيلها: الوسوم، المناسبة.',
  );
  await fireEvent.press(screen.getByTestId('unsaved-links-retry'));
  expect(await screen.findByText('لم تُحفظ بعد. حاول مرة أخرى، أو أضفها عبر تعديل.')).toBeTruthy();
  expect(screen.getByTestId('unsaved-links')).toHaveTextContent(
    'حُفظت المعاملة، لكن لم تُحفظ بعض تفاصيلها: المناسبة.',
  );
});
