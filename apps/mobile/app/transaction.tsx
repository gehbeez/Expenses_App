import { useLocalSearchParams } from 'expo-router';
import { RefundDetailScreen } from '../src/refunds/RefundScreens.tsx';
import { TransactionDetailScreen } from '../src/transactions/TransactionDetailScreen.tsx';

/** S05, above the tabs. */
export default function TransactionScreen() {
  const { type, id } = useLocalSearchParams<{ type?: string; id?: string }>();
  if (type === 'refund') return <RefundDetailScreen id={id ?? ''} />;
  return (
    <TransactionDetailScreen
      entry={{ type: type === 'transfer' ? 'transfer' : 'transaction', id: id ?? '' }}
    />
  );
}
