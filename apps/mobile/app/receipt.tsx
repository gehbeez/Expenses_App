import { useLocalSearchParams } from 'expo-router';
import { ReceiptScreen } from '../src/transactions/ReceiptScreen.tsx';

/** EP-017 (ADR-052), above the tabs: S18, the receipt of an expense or its purchase. */
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReceiptScreen id={id} />;
}
