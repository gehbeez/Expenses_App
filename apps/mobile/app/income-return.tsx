import { useLocalSearchParams } from 'expo-router';
import { IncomeReturnScreen } from '../src/transactions/IncomeReturnScreen.tsx';

/** ADR-050 (EP-116), above the tabs: return an income; `id` is the income transaction. */
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <IncomeReturnScreen id={id} />;
}
