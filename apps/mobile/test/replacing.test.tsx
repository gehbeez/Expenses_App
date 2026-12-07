import type { OpenedBackup, OpenProfile } from '@expense-planner/application';
import { useQuery } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '../src/app-state/AppProvider.tsx';
import { fakeDeps } from './fakeDeps.ts';
import { METRICS, fakeHost } from './helpers.tsx';

/**
 * EP-112: a restore over this device's data closes its database and opens it again. A read begun
 * through the closed one must never reach what the screens show after the restore (EP-108 on web).
 */
const mockRestore = jest.fn<Promise<OpenProfile>, []>();
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<object>('@expense-planner/application'),
  restoreBackup: () => mockRestore(),
}));

const PROFILE = '00000000-0000-4000-8000-0000000000aa';
const restored = {
  session: { profileId: PROFILE },
  profile: { id: PROFILE, locale: 'en' },
} as unknown as OpenProfile;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Reads through the database of the profile the screen was handed (closed after a restore). */
const read = jest.fn<Promise<string>, [OpenProfile | null]>();
let restoreError: unknown = null;

function Probe() {
  const { app } = useApp();
  const active = app.status === 'ready' || app.status === 'onboarding' ? app.active : null;
  const query = useQuery({
    queryKey: ['probe'],
    queryFn: () => read(active),
    // No garbage-collection timer to keep Jest running, as in the other screen tests.
    gcTime: Infinity,
  });
  return (
    <Text testID="probe">{query.isError ? 'Something went wrong' : (query.data ?? 'loading')}</Text>
  );
}

/** Whether the screen is open; kept like a route, so it survives the screens remounting. */
let screenOpen = false;

/** The app around a screen that opens on request, as one opened while the restore runs. */
function Harness() {
  const { restoreApp } = useApp();
  const [open, setOpen] = useState(() => screenOpen);
  return (
    <>
      {open && <Probe />}
      <Pressable
        testID="open-screen"
        onPress={() => {
          screenOpen = true;
          setOpen(true);
        }}
      />
      <Pressable
        testID="restore"
        onPress={() =>
          void restoreApp({} as OpenedBackup).catch((error: unknown) => {
            restoreError = error;
          })
        }
      />
    </>
  );
}

async function renderApp() {
  const setup = fakeDeps();
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AppProvider deps={setup.deps} host={fakeHost(false).host}>
        <Harness />
      </AppProvider>
    </SafeAreaProvider>,
  );
  return setup;
}

/** Settles a promise the app waits on, and lets the app take it up. */
async function settle(run: () => void) {
  await act(async () => {
    run();
    await Promise.resolve();
  });
}

beforeEach(() => {
  read.mockReset();
  mockRestore.mockReset();
  restoreError = null;
  screenOpen = false;
});

describe('restore on Android (EP-112)', () => {
  it('shows the restored data, never an error from a read through the closed database', async () => {
    const { deps } = await renderApp();
    const work = deferred<OpenProfile>();
    mockRestore.mockReturnValueOnce(work.promise);
    await fireEvent.press(screen.getByTestId('restore'));
    expect(screen.getByTestId('replacing-cover')).toHaveTextContent('Restoring your data…');

    // The backup is written; the app has not moved to the reopened database yet.
    const load = deps.registry.load.bind(deps.registry);
    const registry = deferred<void>();
    deps.registry.load = () => registry.promise.then(load);
    await settle(() => work.resolve(restored));
    // A screen opens in that moment, and reads through the database the restore closed.
    const stale = deferred<string>();
    read.mockImplementation((active) =>
      active === restored ? Promise.resolve('restored') : stale.promise,
    );
    // The app under the cover is hidden from TalkBack, so this finds it among hidden elements.
    expect(screen.queryByTestId('open-screen')).toBeNull();
    await fireEvent.press(screen.getByTestId('open-screen', { includeHiddenElements: true }));
    await settle(() => registry.resolve());
    // The closed database fails that read, after the app has moved to the new one.
    await settle(() => stale.reject(new Error('database closed')));

    expect(await screen.findByText('restored')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(restoreError).toBeNull();
  });

  it('lifts the cover once the new screens show', async () => {
    await renderApp();
    const work = deferred<OpenProfile>();
    mockRestore.mockReturnValueOnce(work.promise);
    await fireEvent.press(screen.getByTestId('restore'));
    expect(screen.getByTestId('replacing-cover')).toHaveTextContent('Restoring your data…');
    await settle(() => work.resolve(restored));
    expect(screen.queryByTestId('replacing-cover')).toBeNull();
  });

  it('lifts the cover when the restore fails, and keeps the screens', async () => {
    await renderApp();
    read.mockResolvedValue('before');
    await fireEvent.press(screen.getByTestId('open-screen'));
    expect(await screen.findByText('before')).toBeTruthy();
    const work = deferred<OpenProfile>();
    mockRestore.mockReturnValueOnce(work.promise);
    await fireEvent.press(screen.getByTestId('restore'));
    expect(screen.getByTestId('replacing-cover')).toBeTruthy();
    await settle(() => work.reject(new Error('wrong passphrase')));

    expect(restoreError).toEqual(new Error('wrong passphrase'));
    expect(screen.queryByTestId('replacing-cover')).toBeNull();
    expect(screen.getByText('before')).toBeTruthy();
  });
});
