import { translate } from '@expense-planner/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { NewerVersionNotice } from '../src/sync/NewerVersionNotice.tsx';
import { renderIn } from './helpers.tsx';

// EP-114 (ADR-051): a record held for a newer app version says why it cannot be changed.
const HELD = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

async function renderNotice(id: string, language: 'en' | 'ar' = 'en') {
  const get = jest.fn((key: string) =>
    Promise.resolve(key === 'sync.heldIds' ? JSON.stringify([HELD]) : null),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    app: { status: 'ready', deviceId: 'd', active: { session: { settings: { syncMeta: get } } } },
  } as unknown as AppContextValue;
  await renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <NewerVersionNotice id={id} />
      </AppContext>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(get).toHaveBeenCalledWith('sync.heldIds'));
}

describe('newer version notice (EP-114)', () => {
  it('shows on a held record, in English and Arabic', async () => {
    await renderNotice(HELD);
    expect(
      await screen.findByText(translate('en', 'sync.newerVersion'), {}, { timeout: 5000 }),
    ).toBeTruthy();
    await renderNotice(HELD, 'ar');
    expect(
      await screen.findByText(translate('ar', 'sync.newerVersion'), {}, { timeout: 5000 }),
    ).toBeTruthy();
  });

  it('is absent on any other record', async () => {
    await renderNotice(OTHER);
    expect(screen.queryByTestId('newer-version')).toBeNull();
  });
});
