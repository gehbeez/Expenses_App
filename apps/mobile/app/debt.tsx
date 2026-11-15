import { useLocalSearchParams } from 'expo-router';
import { DebtDetailScreen } from '../src/debts/DebtScreens.tsx';

/** S15 (EP-016), above the tabs: one debt and its payments. */
export default function DebtRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DebtDetailScreen id={id} />;
}
