import { MORE_ITEMS, TABS } from '@expense-planner/ui';
import { screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppContext } from '../src/app-state/AppProvider.tsx';
import { HomeScreen } from '../src/components/HomeScreen.tsx';
import { MoreHub } from '../src/components/MoreHub.tsx';
import { PlaceholderScreen } from '../src/components/PlaceholderScreen.tsx';
import { renderIn } from './helpers.tsx';

// Link needs a router; the hub only needs it to render its child.
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

describe('placeholder screens (S01-S20 traceability)', () => {
  for (const tab of TABS.filter((t) => t.screen)) {
    it(`${tab.screen} shows its ID and backlog item`, async () => {
      if (!tab.screen) return;
      await renderIn('en', <PlaceholderScreen screen={tab.screen} />);
      expect(await screen.findByTestId(`screen-${tab.screen}`)).toBeTruthy();
      expect(screen.getByText(tab.screen)).toBeTruthy();
      expect(screen.getByText(/^This screen arrives with backlog item EP-\d{3}\.$/)).toBeTruthy();
      expect(screen.getByRole('header')).toBeTruthy();
    });
  }
});

describe('Home (S02)', () => {
  it('greets the profile by name and says there is no data yet', async () => {
    const value = {
      app: {
        status: 'ready' as const,
        deviceId: 'd',
        active: {
          profile: {} as never,
          session: {
            profileId: 'p',
            profiles: { get: () => Promise.resolve({ name: 'Sara' }) },
          } as never,
        },
      },
      deps: {} as never,
      createProfile: jest.fn(),
      createWallet: jest.fn(),
      finishOnboarding: jest.fn(),
    };
    await renderIn(
      'ar',
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}
      >
        <AppContext value={value}>
          <HomeScreen />
        </AppContext>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('مرحبًا، Sara')).toBeTruthy();
    expect(screen.getByText('لا توجد معاملات بعد.')).toBeTruthy();
    expect(screen.getByTestId('screen-S02')).toBeTruthy();
  });
});

describe('More hub', () => {
  it('lists every More destination with its screen ID and the language switch', async () => {
    await renderIn('en', <MoreHub />);
    expect(await screen.findByRole('header', { name: 'More' })).toBeTruthy();
    for (const item of MORE_ITEMS) {
      expect(screen.getByTestId(`more-${item.screen}`)).toBeTruthy();
      expect(screen.getByText(item.screen)).toBeTruthy();
    }
    expect(screen.getByText('Statistics')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'English', checked: true })).toBeTruthy();
  });

  it('is translated in Arabic', async () => {
    await renderIn('ar', <MoreHub />);
    expect(await screen.findByRole('header', { name: 'المزيد' })).toBeTruthy();
    expect(screen.getByText('الإعدادات')).toBeTruthy();
  });
});
