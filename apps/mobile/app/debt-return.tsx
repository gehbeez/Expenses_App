import { useLocalSearchParams } from 'expo-router';
import { ReturnScreen } from '../src/debts/ReturnScreen.tsx';

/** ADR-048 (EP-104), above the tabs: Return of an installment purchase; `id` is the purchase. */
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReturnScreen id={id} />;
}
