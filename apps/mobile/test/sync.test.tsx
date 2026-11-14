import * as application from '@expense-planner/application';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { CloudScreen, OnboardingSignIn } from '../src/sync/CloudScreen.tsx';
import { SyncContext } from '../src/sync/SyncProvider.tsx';
import { renderIn } from './helpers.tsx';

// EP-020 S17 and the S01 sign-in, screens only: the use cases are tested in
// packages/application (account.test.ts) and against the local stack.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  cloudStatus: jest.fn(),
  openCloudAccount: jest.fn(),
  requestSignInCode: jest.fn(),
  verifySignInCode: jest.fn(),
  decideLink: jest.fn(),
  linkThisDevice: jest.fn(),
  signOutOfCloud: jest.fn(() => Promise.resolve()),
}));
jest.mock('../src/services/files.ts', () => ({
  saveAndShare: jest.fn(() => Promise.resolve()),
  pickText: jest.fn(),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const USER = { id: 'u1', email: 'a@example.com' };

function contextValue(configured: boolean, ready = true): AppContextValue {
  const active = { profile: { timeZone: 'Asia/Riyadh' } as never, session: {} as never };
  return {
    app: ready
      ? { status: 'ready', deviceId: 'd', active }
      : { status: 'onboarding', deviceId: 'd', active: null },
    deps: (configured ? { cloud: jest.fn() } : {}) as never,
    createProfile: jest.fn(),
    createWallet: jest.fn(),
    finishOnboarding: jest.fn(),
    theme: 'system',
    setTheme: jest.fn(),
    profileChanged: jest.fn(),
    resetApp: jest.fn(() => Promise.resolve()),
    restoreApp: jest.fn(() => Promise.resolve()),
    adoptedApp: jest.fn(() => Promise.resolve()),
  };
}

function renderScreen(
  element: React.ReactElement,
  value: AppContextValue,
  language: 'en' | 'ar' = 'en',
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  // A controller that is never started: these tests cover the screens, not sync runs.
  const sync = new application.SyncController(
    { ...(value.deps as object), events: new application.ChangeEvents() } as never,
    ('active' in value.app && value.app.active ? value.app.active : { session: {} }) as never,
    { setTimer: () => 0, clearTimer: () => undefined, now: () => 0, backoff: () => 0 },
  );
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <SyncContext value={sync}>{element}</SyncContext>
      </AppContext>
    </QueryClientProvider>,
  );
}

async function signIn() {
  await fireEvent.changeText(await screen.findByTestId('cloud-email'), 'a@example.com');
  await fireEvent.press(screen.getByTestId('cloud-send-code'));
  await fireEvent.changeText(await screen.findByTestId('cloud-code'), '123456');
  await fireEvent.press(screen.getByTestId('cloud-verify'));
}

describe('S17 Cloud and sync', () => {
  beforeEach(() => {
    mocked.cloudStatus.mockResolvedValue({ link: null, signedIn: false });
    mocked.openCloudAccount.mockResolvedValue({ account: {}, storage: {} } as never);
    mocked.requestSignInCode.mockResolvedValue('a@example.com');
    mocked.verifySignInCode.mockResolvedValue(USER);
  });

  it('says so when this build has no cloud configuration, and opens no client', async () => {
    await renderScreen(<CloudScreen />, contextValue(false));
    expect(
      await screen.findByText("Cloud sign-in isn't available in this version of the app."),
    ).toBeTruthy();
    expect(mocked.openCloudAccount).not.toHaveBeenCalled();
  });

  it('signed out: email, then code; no client before Send code (E6)', async () => {
    mocked.decideLink.mockResolvedValue({ kind: 'newCloud' });
    await renderScreen(<CloudScreen />, contextValue(true));
    expect(await screen.findByTestId('cloud-email')).toBeTruthy();
    expect(mocked.openCloudAccount).not.toHaveBeenCalled();
    await fireEvent.changeText(await screen.findByTestId('cloud-email'), 'a@example.com');
    await fireEvent.press(screen.getByTestId('cloud-send-code'));
    // The field's left-to-right mark must not take one of the code's 6 places (EP-020).
    const code = await screen.findByTestId('cloud-code');
    expect(code.props.maxLength).toBe(7);
    await fireEvent.changeText(code, '\u200E123456');
    expect(code.props.value).toBe('\u200E123456');
    await fireEvent.press(screen.getByTestId('cloud-verify'));
    expect(await screen.findByTestId('cloud-link')).toBeTruthy();
    expect(mocked.verifySignInCode).toHaveBeenCalledWith({}, 'a@example.com', '123456');
  });

  it('case A uploads only after Link this device is pressed', async () => {
    mocked.decideLink.mockResolvedValue({ kind: 'newCloud' });
    mocked.linkThisDevice.mockResolvedValue({} as never);
    await renderScreen(<CloudScreen />, contextValue(true));
    await signIn();
    await fireEvent.press(await screen.findByTestId('cloud-link'));
    await waitFor(() => expect(mocked.linkThisDevice).toHaveBeenCalledTimes(1));
  });

  it('case D offers Keep local first; Replace waits for a checked backup', async () => {
    mocked.decideLink.mockResolvedValue({ kind: 'conflict', profile: {} as never });
    await renderScreen(<CloudScreen />, contextValue(true));
    await signIn();
    expect(await screen.findByTestId('cloud-keep-local')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cloud-replace'));
    expect(await screen.findByTestId('replace-make-backup')).toBeTruthy();
    expect(screen.queryByTestId('replace-confirm')).toBeNull();
  });

  it('a wrong code shows its message in Arabic', async () => {
    mocked.verifySignInCode.mockRejectedValue(new application.AccountError('code'));
    await renderScreen(<CloudScreen />, contextValue(true), 'ar');
    await signIn();
    expect(await screen.findByText('الرمز غير صحيح أو انتهت صلاحيته.')).toBeTruthy();
  });
});

describe('S01 sign-in', () => {
  it('is hidden without cloud configuration', async () => {
    await renderScreen(<OnboardingSignIn />, contextValue(false, false));
    expect(screen.queryByTestId('s01-sign-in')).toBeNull();
  });

  it('an empty account signs out and says to set up the device first', async () => {
    mocked.openCloudAccount.mockResolvedValue({ account: {}, storage: {} } as never);
    mocked.requestSignInCode.mockResolvedValue('a@example.com');
    mocked.verifySignInCode.mockResolvedValue(USER);
    mocked.decideLink.mockResolvedValue({ kind: 'noLocalProfile' });
    await renderScreen(<OnboardingSignIn />, contextValue(true, false));
    await fireEvent.press(await screen.findByTestId('s01-sign-in'));
    await signIn();
    expect(await screen.findByTestId('s01-empty-account')).toBeTruthy();
    expect(mocked.signOutOfCloud).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('cloud-email')).toBeTruthy();
  });
});
