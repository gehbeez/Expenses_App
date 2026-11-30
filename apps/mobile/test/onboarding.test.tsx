import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Text, type AlertButton } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppGate } from '../src/app-state/AppGate.tsx';
import { AppProvider } from '../src/app-state/AppProvider.tsx';
import { fakeDeps } from './fakeDeps.ts';
import { METRICS, fakeHost } from './helpers.tsx';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
}));

afterEach(() => {
  jest.restoreAllMocks();
  mockReplace.mockClear();
});

const PROFILE = '00000000-0000-4000-8000-0000000000aa';

async function renderApp(options: { language?: 'en' | 'ar'; rtl?: boolean } = {}) {
  const setup = fakeDeps(options.language ? { language: options.language } : {});
  const direction = fakeHost(options.rtl ?? false);
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AppProvider deps={setup.deps} host={direction.host}>
        <AppGate>
          <Text>APP READY</Text>
        </AppGate>
      </AppProvider>
    </SafeAreaProvider>,
  );
  return { ...setup, ...direction };
}

const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));

describe('a database newer than the app (ADR-018)', () => {
  async function renderNewer(language: 'en' | 'ar', code = 'UPGRADE_REQUIRED') {
    const setup = fakeDeps({ language, activeProfileId: PROFILE, deviceId: PROFILE });
    const refused = Object.assign(new Error('newer'), { code });
    setup.deps.opener.open = () => Promise.reject(refused);
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <AppProvider deps={setup.deps} host={fakeHost(language === 'ar').host}>
          <AppGate>
            <Text>APP READY</Text>
          </AppGate>
        </AppProvider>
      </SafeAreaProvider>,
    );
  }

  it('asks to update in English, and never shows the app', async () => {
    await renderNewer('en');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Update the app to continue/);
    expect(screen.queryByText('APP READY')).toBeNull();
  });

  it('asks to update in the saved language', async () => {
    await renderNewer('ar');
    expect(await screen.findByRole('alert')).toHaveTextContent(/حدّث التطبيق للمتابعة/);
  });

  it('keeps the general message for other failures', async () => {
    await renderNewer('en', 'INTERNAL_ERROR');
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't be opened on this device/);
  });
});

describe('S01 onboarding (EP-008)', () => {
  it('creates the profile and first wallet offline, then shows the app', async () => {
    const { databases, registry } = await renderApp();
    expect(await screen.findByText('Step 1 of 4')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'English', checked: true })).toBeTruthy();
    await press('Continue');

    await fireEvent.changeText(screen.getByLabelText('Base currency'), 'kuwait');
    await fireEvent.press(screen.getByTestId('currency-KWD'));
    expect(screen.getByRole('radio', { name: 'Kuwaiti Dinar, KWD', checked: true })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Profile name (optional)'), ' Sara ');
    await press('Continue');

    expect(await screen.findByText('Your data stays on this device')).toBeTruthy();
    await press('Continue offline');

    expect(await screen.findByText('Add your first wallet')).toBeTruthy();
    expect(screen.getByLabelText('Wallet name').props.value).toBe('Cash');
    await fireEvent.changeText(screen.getByLabelText('Opening balance (optional)'), '1.5');
    expect(screen.getByLabelText('KWD 1.500')).toBeTruthy();
    await press('Create wallet');

    expect(await screen.findByText('APP READY')).toBeTruthy();
    // EP-097 (D5): a link that started the app before onboarding is not followed; Home opens.
    expect(mockReplace).toHaveBeenCalledWith('/');
    const [db] = [...databases.values()];
    expect(db?.profile).toMatchObject({ name: 'Sara', baseCurrency: 'KWD', locale: 'en' });
    expect(db?.wallets).toEqual([
      expect.objectContaining({ name: 'Cash', currency: 'KWD', openingMinor: 1500 }),
    ]);
    expect(registry()).toMatchObject({ language: 'en', pendingProfileId: null });
    expect(registry().activeProfileId).toBe(db?.profile?.id);
  });

  it('shows field errors and allows skipping the wallet', async () => {
    const { databases } = await renderApp();
    await press('Continue');
    await fireEvent.changeText(screen.getByLabelText('Profile name (optional)'), 'x'.repeat(81));
    await press('Continue');
    expect(await screen.findByText('Use 80 characters or fewer.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Profile name (optional)'), '');
    await fireEvent.changeText(screen.getByLabelText('Base currency'), 'zzzz');
    expect(screen.getByText('No currency matches.')).toBeTruthy();
    await press('Continue');
    await press('Continue offline');

    await fireEvent.changeText(screen.getByLabelText('Opening balance (optional)'), '12.345');
    await press('Create wallet');
    expect(
      await screen.findByText('Enter an amount like 1250.50, with up to 2 decimal places.'),
    ).toBeTruthy();
    await press('Skip for now');
    expect(await screen.findByText('APP READY')).toBeTruthy();
    expect([...databases.values()][0]?.wallets).toEqual([]);
  });

  it('opens in Arabic when Arabic was chosen before the restart', async () => {
    const { calls } = await renderApp({ language: 'ar', rtl: true });
    expect(await screen.findByText('الخطوة 1 من 4')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'العربية', checked: true })).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('restarts at startup when the saved language needs another direction', async () => {
    const { calls } = await renderApp({ language: 'ar', rtl: false });
    await waitFor(() => expect(calls).toEqual(['setRTL:true', 'restart']));
    expect(screen.queryByText('Step 1 of 4')).toBeNull();
  });

  it('asks before restarting into Arabic and saves the choice first', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const { calls, registry } = await renderApp();
    await fireEvent.press(await screen.findByRole('radio', { name: 'العربية' }));
    const [title, message, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect([title, message]).toEqual([
      'Language',
      'The app restarts to switch the layout direction.',
    ]);
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Restart']);
    expect(registry().language).toBeNull();
    buttons[1]?.onPress?.();
    await waitFor(() => expect(calls).toEqual(['setRTL:true', 'restart']));
    expect(registry().language).toBe('ar');
  });
});
