import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert, Text, type AlertButton } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LanguageSwitch } from '../src/components/LanguageSwitch.tsx';
import { LanguageProvider, useLanguage } from '../src/language/LanguageProvider.tsx';
import { fakeHost, memoryStore, renderIn } from './helpers.tsx';

function Probe() {
  const { language, direction, t } = useLanguage();
  return <Text testID="probe">{`${language} ${direction} ${t('nav.home')}`}</Text>;
}

afterEach(() => jest.restoreAllMocks());

describe('LanguageProvider (ADR-011, ADR-013)', () => {
  it('starts in English when nothing is saved', async () => {
    const { store } = memoryStore(null);
    const { host, calls } = fakeHost(false);
    await render(
      <LanguageProvider store={store} host={host}>
        <Probe />
      </LanguageProvider>,
    );
    expect((await screen.findByTestId('probe')).props.children).toBe('en ltr Home');
    expect(calls).toEqual([]);
  });

  it('opens in Arabic when Arabic is saved and the layout is already RTL', async () => {
    const { store } = memoryStore('ar');
    const { host, calls } = fakeHost(true);
    await render(
      <LanguageProvider store={store} host={host}>
        <Probe />
      </LanguageProvider>,
    );
    expect((await screen.findByTestId('probe')).props.children).toBe('ar rtl الرئيسية');
    expect(calls).toEqual([]);
  });

  it('fixes the native direction and restarts when it disagrees with the saved choice', async () => {
    const { store } = memoryStore('ar');
    const { host, calls } = fakeHost(false);
    await render(
      <LanguageProvider store={store} host={host}>
        <Probe />
      </LanguageProvider>,
    );
    await waitFor(() => expect(calls).toEqual(['setRTL:true', 'restart']));
    expect(screen.queryByTestId('probe')).toBeNull();
  });

  it('falls back to English when the saved choice cannot be read', async () => {
    const { host } = fakeHost(false);
    const store = { load: () => Promise.reject(new Error('disk')), save: () => Promise.resolve() };
    await render(
      <LanguageProvider store={store} host={host}>
        <Probe />
      </LanguageProvider>,
    );
    expect((await screen.findByTestId('probe')).props.children).toBe('en ltr Home');
  });
});

describe('LanguageSwitch', () => {
  const metrics = {
    frame: { x: 0, y: 0, width: 390, height: 844 },
    insets: { top: 0, left: 0, right: 0, bottom: 0 },
  };

  it('asks before restarting and does nothing on cancel', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const { saved, calls } = await renderIn('en', <LanguageSwitch />);
    await fireEvent.press(await screen.findByTestId('language-ar'));
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Language');
    expect(message).toBe('The app restarts to switch the layout direction.');
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Restart']);
    expect(buttons[0]?.style).toBe('cancel');
    expect(saved).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('saves the choice before switching direction and restarting', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const { store, saved } = memoryStore('en');
    const { host, calls } = fakeHost(false);
    const order: string[] = [];
    const recordingStore = {
      load: () => store.load(),
      save: async (l: 'en' | 'ar') => {
        order.push(`save:${l}`);
        await store.save(l);
      },
    };
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <LanguageProvider
          store={recordingStore}
          host={{
            ...host,
            setRTL: (r) => {
              order.push(`setRTL:${r}`);
              host.setRTL(r);
            },
            restart: (why) => {
              order.push('restart');
              return host.restart(why);
            },
          }}
        >
          <LanguageSwitch />
        </LanguageProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(await screen.findByTestId('language-ar'));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    buttons.find((b) => b.text === 'Restart')?.onPress?.();
    await waitFor(() => expect(order).toEqual(['save:ar', 'setRTL:true', 'restart']));
    expect(saved).toEqual(['ar']);
    expect(calls).toEqual(['setRTL:true', 'restart']);
  });

  it('shows the Arabic prompt when switching from Arabic to English', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await renderIn('ar', <LanguageSwitch />);
    expect(await screen.findByRole('radio', { name: 'العربية', checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('language-en'));
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('اللغة');
    expect(buttons.map((b) => b.text)).toEqual(['إلغاء', 'إعادة التشغيل']);
  });

  it('ignores a press on the current language', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await renderIn('en', <LanguageSwitch />);
    await fireEvent.press(await screen.findByTestId('language-en'));
    expect(alert).not.toHaveBeenCalled();
  });
});
