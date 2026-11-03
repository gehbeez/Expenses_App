import { MORE_ITEMS, TABS } from '@expense-planner/ui';
import { screen } from '@testing-library/react-native';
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

  it('shows sample amounts on Home in Arabic', async () => {
    await renderIn('ar', <PlaceholderScreen screen="S02" sampleAmounts />);
    expect(await screen.findByRole('header', { name: 'الرئيسية' })).toBeTruthy();
    expect(screen.getAllByTestId('amount')).toHaveLength(3);
    expect(screen.getByText('دخل')).toBeTruthy();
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
