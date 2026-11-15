import { turnOnAppLock } from '@expense-planner/application';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { LockGate } from '../src/lock/AppLock.tsx';
import { fakeDeps } from './fakeDeps.ts';
import { renderIn } from './helpers.tsx';

// EP-029 on Android: the lock covers the app on start and return, wrong PINs wait, biometrics
// unlock (D12), FLAG_SECURE while the lock is on (D13), and a forgotten PIN leads to Reset (D14).

jest.mock('../src/services/pbkdf2.ts', () => ({
  nativePbkdf2: jest.requireActual<typeof import('@expense-planner/application')>(
    '@expense-planner/application',
  ).pbkdf2Js,
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(() => Promise.resolve(true)),
  isEnrolledAsync: jest.fn(() => Promise.resolve(true)),
  authenticateAsync: jest.fn(() => Promise.resolve({ success: false })),
}));
jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(() => Promise.resolve()),
  allowScreenCaptureAsync: jest.fn(() => Promise.resolve()),
}));

const auth = jest.mocked(LocalAuthentication);
const capture = jest.mocked(ScreenCapture);
jest.setTimeout(60_000);
afterEach(() => jest.clearAllMocks());

const crypto = { randomBytes: (n: number) => new Uint8Array(n).fill(7), iterations: 10_000 };

let appStateListener: ((state: AppStateStatus) => void) | null = null;
jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
  appStateListener = listener;
  return { remove: () => (appStateListener = null) };
});

async function setup(options: { biometrics?: boolean; lockAfterSeconds?: 0 | 60 } = {}) {
  // The real clock, as the lock screen counts the wait down with Date.now().
  const deps = { ...fakeDeps().deps, clock: { now: () => new Date().toISOString() } };
  await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468', ...options });
  const resetApp = jest.fn(() => Promise.resolve());
  const value = { deps, resetApp } as unknown as AppContextValue;
  await renderIn(
    'en',
    <AppContext value={value}>
      <LockGate>
        <Text>Balance 777</Text>
      </LockGate>
    </AppContext>,
  );
  return { resetApp };
}

const unlock = async (pin: string) => {
  await fireEvent.changeText(screen.getByTestId('lock-pin'), pin);
  await fireEvent.press(screen.getByTestId('lock-unlock'));
  // The PIN field empties once the check is done.
  // PBKDF2 runs in JS here, slow while the other packages' tests share the machine.
  await waitFor(() => expect(screen.queryByDisplayValue(pin)).toBeNull(), { timeout: 10_000 });
};

describe('EP-029 lock gate', () => {
  it('shows nothing of the app on start, and opens with the right PIN', async () => {
    await setup();
    expect(await screen.findByText('Expense Planner is locked')).toBeTruthy();
    expect(screen.queryByText('Balance 777')).toBeNull();
    expect(capture.preventScreenCaptureAsync).toHaveBeenCalled();
    await unlock('1111');
    expect(
      await screen.findByText('Wrong PIN. Tries left before a wait: 4', {}, { timeout: 10_000 }),
    ).toBeTruthy();
    expect(screen.queryByText('Balance 777')).toBeNull();
    await unlock('2468');
    await waitFor(() => expect(screen.getByText('Balance 777')).toBeTruthy(), { timeout: 10_000 });
  });

  it('waits after five wrong PINs', async () => {
    await setup();
    await screen.findByText('Expense Planner is locked');
    for (let i = 0; i < 5; i++) await unlock('1111');
    expect(await screen.findByText(/Too many wrong tries/, {}, { timeout: 10_000 })).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('lock-pin'), '2468');
    expect(screen.getByTestId('lock-unlock')).toBeDisabled();
  });

  it('locks again on return after the chosen time, hiding the app from screen readers', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-11-15T10:00:00.000Z'), doNotFake: ['nextTick'] });
    try {
      await setup({ lockAfterSeconds: 60 });
      await screen.findByText('Expense Planner is locked');
      await unlock('2468');
      await waitFor(() => expect(screen.getByText('Balance 777')).toBeTruthy(), {
        timeout: 10_000,
      });
      await act(() => appStateListener?.('background'));
      jest.setSystemTime(Date.parse('2026-11-15T10:00:30.000Z'));
      await act(() => appStateListener?.('active'));
      expect(screen.queryByText('Expense Planner is locked')).toBeNull();
      await act(() => appStateListener?.('background'));
      jest.setSystemTime(Date.parse('2026-11-15T10:02:00.000Z'));
      await act(() => appStateListener?.('active'));
      expect(screen.getByText('Expense Planner is locked')).toBeTruthy();
      // Still mounted, so it opens where it was, but out of the accessibility tree.
      expect(screen.queryByText('Balance 777')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('unlocks with biometrics when they are on and enrolled (D12)', async () => {
    auth.authenticateAsync.mockResolvedValueOnce({ success: true } as never);
    await setup({ biometrics: true });
    await waitFor(() => expect(screen.getByText('Balance 777')).toBeTruthy(), { timeout: 10_000 });
    expect(auth.authenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ disableDeviceFallback: true }),
    );
  });

  it('leads a forgotten PIN to Reset data, after the checkbox (D14)', async () => {
    const { resetApp } = await setup();
    await fireEvent.press(await screen.findByTestId('lock-forgot'));
    expect(screen.getByTestId('forgot-erase')).toBeDisabled();
    await fireEvent.press(screen.getByText("I understand this can't be undone"));
    await fireEvent.press(screen.getByTestId('forgot-erase'));
    expect(resetApp).toHaveBeenCalled();
  });
});
