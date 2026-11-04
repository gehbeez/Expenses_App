import { useLocalSearchParams } from 'expo-router';
import { TransactionDetailScreen } from '../src/transactions/TransactionDetailScreen.tsx';

/** S05, above the tabs. */
export default function TransactionScreen() {
  const { type, id } = useLocalSearchParams<{ type?: string; id?: string }>();
  return (
    <TransactionDetailScreen
      entry={{ type: type === 'transfer' ? 'transfer' : 'transaction', id: id ?? '' }}
    />
  );
}
