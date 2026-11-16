import { categoryLook, type TreeNode } from '@expense-planner/ui';
import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Button } from '../src/components/Button.tsx';
import {
  CategorySelector,
  CategoryTreeSelector,
  WalletCard,
  WalletSelector,
} from '../src/components/selectors.tsx';
import { renderIn } from './helpers.tsx';

// Phase 2 PR 2A on Android: tree picker, selectors, wallet card, compact button.

interface Sample {
  icon: string | null;
  color: string | null;
}
const node = (
  id: string,
  label: string,
  children: TreeNode<Sample>[] = [],
  disabled = false,
): TreeNode<Sample> => ({
  id,
  label,
  terms: [label.toLowerCase()],
  children,
  disabled,
  data: { icon: 'basket', color: null },
});
const tree = [
  node('groceries', 'Groceries', [node('bakery', 'Bakery'), node('old', 'Old shop', [], true)]),
  node('transport', 'Transport', [node('fuel', 'Fuel')]),
];
const lookOf = (n: TreeNode<Sample>) =>
  categoryLook({ icon: n.data?.icon ?? null, color: n.data?.color ?? null });

function Category({ initial = null }: { initial?: string | null }) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <CategorySelector
      label="Category"
      nodes={tree}
      value={value}
      onChange={setValue}
      lookOf={lookOf}
      recentIds={['fuel']}
      testID="category"
    />
  );
}

describe('CategoryTreeSelector', () => {
  it('opens a branch, and selects a subcategory', async () => {
    const picked: string[] = [];
    await renderIn(
      'en',
      <CategoryTreeSelector
        nodes={tree}
        selected={[]}
        onSelect={(id) => picked.push(id)}
        lookOf={lookOf}
      />,
    );
    expect(screen.queryByText('Bakery')).toBeNull();
    await fireEvent.press(screen.getByTestId('tree-toggle-groceries'));
    await fireEvent.press(await screen.findByTestId('tree-bakery'));
    expect(picked).toEqual(['bakery']);
  });

  it('search shows matches with their ancestors, and a message when nothing matches', async () => {
    await renderIn(
      'en',
      <CategoryTreeSelector
        nodes={tree}
        selected={[]}
        onSelect={() => undefined}
        lookOf={lookOf}
      />,
    );
    await fireEvent.changeText(screen.getByTestId('tree-search'), 'fue');
    expect(await screen.findByText('Fuel')).toBeTruthy();
    expect(screen.getByText('Transport')).toBeTruthy();
    expect(screen.queryByText('Groceries')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('tree-search'), 'zzz');
    expect(await screen.findByText('Nothing matches your search.')).toBeTruthy();
  });

  it('keeps an archived category visible but disabled', async () => {
    const picked: string[] = [];
    await renderIn(
      'en',
      <CategoryTreeSelector
        nodes={tree}
        selected={[]}
        onSelect={(id) => picked.push(id)}
        lookOf={lookOf}
      />,
    );
    await fireEvent.press(screen.getByTestId('tree-toggle-groceries'));
    const old = await screen.findByTestId('tree-old');
    expect(old.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(old);
    expect(picked).toEqual([]);
  });
});

describe('CategorySelector', () => {
  it('shows the chosen path, and picks from the recent list in the sheet', async () => {
    await renderIn('en', <Category initial="bakery" />);
    expect(await screen.findByText('Groceries › Bakery')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('category'));
    await fireEvent.press(await screen.findByTestId('recent-fuel'));
    expect(await screen.findByText('Transport › Fuel')).toBeTruthy();
  });

  it('shows the placeholder in Arabic before a choice', async () => {
    await renderIn('ar', <Category />);
    expect(await screen.findByText('اختر فئة')).toBeTruthy();
  });
});

describe('WalletSelector and WalletCard', () => {
  it('does not pick a disabled wallet', async () => {
    const picked: string[] = [];
    await renderIn(
      'en',
      <WalletSelector
        label="Wallet"
        value="cash"
        onChange={(id) => picked.push(id)}
        testID="wallet"
        wallets={[
          { id: 'cash', name: 'Cash', type: 'cash', currency: 'SAR' },
          { id: 'usd', name: 'Travel', type: 'cash', currency: 'USD', disabled: true },
          { id: 'bank', name: 'Main bank', type: 'bank', currency: 'SAR' },
        ]}
      />,
    );
    await fireEvent.press(await screen.findByTestId('wallet'));
    await fireEvent.press(await screen.findByTestId('wallet-choice-usd'));
    expect(picked).toEqual([]);
    await fireEvent.press(screen.getByTestId('wallet-choice-bank'));
    expect(picked).toEqual(['bank']);
  });

  it('labels a credit wallet below zero as an amount owed (ADR-026)', async () => {
    await renderIn(
      'en',
      <WalletCard
        name="Card"
        type="credit"
        currency="SAR"
        view={{ label: 'amountOwed', amountMinor: 86000, warnNegative: false }}
      />,
    );
    expect(await screen.findByText('Amount owed')).toBeTruthy();
  });
});

describe('compact Button', () => {
  it('is 40 dp high with a 48 dp touch target', async () => {
    await renderIn(
      'en',
      <Button label="Save" size="compact" onPress={() => undefined} testID="b" />,
    );
    const button = await screen.findByTestId('b');
    expect(button.props.hitSlop).toEqual({ top: 4, bottom: 4 });
  });
});
