import { formatAmount, toIsolatedText } from '@expense-planner/ui';
import { screen } from '@testing-library/react-native';
import { AmountText } from '../src/components/AmountText.tsx';
import { renderIn } from './helpers.tsx';

const NBSP = ' ';
const money = { currency: 'SAR', amountMinor: -8725 } as const;

describe('AmountText (EP-003a spike 4)', () => {
  it('renders the isolated amount with a text label in English', async () => {
    await renderIn('en', <AmountText money={money} kind="expense" />);
    expect(await screen.findByText('Expense')).toBeTruthy();
    expect(screen.getByTestId('amount-value').props.children).toBe(
      toIsolatedText(formatAmount(money, 'en')),
    );
    expect(screen.getByLabelText(`Expense, -SAR${NBSP}87.25`)).toBeTruthy();
  });

  it('renders Western digits and an Arabic label in Arabic', async () => {
    await renderIn('ar', <AmountText money={money} kind="expense" />);
    expect(await screen.findByText('مصروف')).toBeTruthy();
    const text = screen.getByTestId('amount-value').props.children as string;
    expect(text).toBe(toIsolatedText(formatAmount(money, 'ar')));
    expect(text).toContain('-87.25');
    expect(text).not.toMatch(/[٠-٩]/);
    expect(screen.getByLabelText(`مصروف, -87.25${NBSP}ر.س.`)).toBeTruthy();
  });

  it('omits the label when no kind is given', async () => {
    await renderIn('en', <AmountText money={{ currency: 'KWD', amountMinor: 1 }} />);
    expect(await screen.findByLabelText(`KWD${NBSP}0.001`)).toBeTruthy();
    expect(screen.queryByText('Expense')).toBeNull();
    expect(screen.queryByText('Income')).toBeNull();
  });
});
