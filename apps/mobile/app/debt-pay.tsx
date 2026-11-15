import { useLocalSearchParams } from 'expo-router';
import { PaymentScreen } from '../src/debts/DebtScreens.tsx';

/** S15 (EP-016), above the tabs: record a payment toward a debt. */
export default function DebtPayRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PaymentScreen id={id} />;
}
