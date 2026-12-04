import { useLocalSearchParams } from 'expo-router';
import { InstallmentPurchaseScreen } from '../src/debts/InstallmentScreens.tsx';

/** S15 (EP-038), above the tabs: buy in installments, optionally prefilled from S04. */
export default function Route() {
  const p = useLocalSearchParams<{
    amount?: string;
    category?: string;
    wallet?: string;
    note?: string;
    at?: string;
  }>();
  return (
    <InstallmentPurchaseScreen
      prefill={{
        amount: p.amount,
        categoryId: p.category,
        walletId: p.wallet,
        description: p.note,
        localDateTime: p.at,
      }}
    />
  );
}
