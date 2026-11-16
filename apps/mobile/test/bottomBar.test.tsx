import { TABS } from '@expense-planner/ui';
import { fireEvent, screen } from '@testing-library/react-native';
import { BottomBar, TAB_ROUTES } from '../src/components/BottomBar.tsx';
import { renderIn } from './helpers.tsx';

describe('BottomBar (blueprint §5)', () => {
  it('shows the tabs in logical order with English labels', async () => {
    await renderIn('en', <BottomBar activeRoute="index" onNavigate={() => undefined} />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.props.testID as string)).toEqual(TABS.map((t) => `tab-${t.id}`));
    expect(screen.getByText('Home')).toBeTruthy();
    expect(screen.getByText('Transactions')).toBeTruthy();
    expect(screen.getByText('Budgets')).toBeTruthy();
    expect(screen.queryByText('Wallets')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Add transaction' })).toBeTruthy();
    // The bar is not an accessible element itself (that would merge its tabs), so its role
    // and label are checked as props.
    expect(screen.getByTestId('bottom-bar').props).toMatchObject({
      accessibilityRole: 'tablist',
      accessibilityLabel: 'Main navigation',
    });
  });

  it('uses Arabic labels and accessibility names', async () => {
    await renderIn('ar', <BottomBar activeRoute="index" onNavigate={() => undefined} />);
    expect((await screen.findByTestId('bottom-bar')).props.accessibilityLabel).toBe(
      'التنقل الرئيسي',
    );
    expect(screen.getByRole('tab', { name: 'إضافة معاملة' })).toBeTruthy();
    for (const label of ['الرئيسية', 'المعاملات', 'الميزانيات', 'المزيد']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it('marks only the active tab as selected', async () => {
    await renderIn('en', <BottomBar activeRoute="transactions" onNavigate={() => undefined} />);
    expect(await screen.findByRole('tab', { name: 'Transactions', selected: true })).toBeTruthy();
    expect(screen.getAllByRole('tab', { selected: true })).toHaveLength(1);
  });

  it('marks More while a wallet screen is open (wallets are listed there, R4)', async () => {
    await renderIn('en', <BottomBar activeRoute="wallets" onNavigate={() => undefined} />);
    expect(await screen.findByRole('tab', { name: 'More', selected: true })).toBeTruthy();
    expect(screen.getAllByRole('tab', { selected: true })).toHaveLength(1);
  });

  it('navigates to the route of the pressed tab', async () => {
    const onNavigate = jest.fn();
    await renderIn('en', <BottomBar activeRoute="index" onNavigate={onNavigate} />);
    await fireEvent.press(await screen.findByTestId('tab-add'));
    await fireEvent.press(screen.getByTestId('tab-home'));
    expect(onNavigate.mock.calls).toEqual([[TAB_ROUTES.add], ['index']]);
  });
});
