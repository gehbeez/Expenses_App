import { useLocalSearchParams } from 'expo-router';
import { EarlySettlementScreen } from '../src/debts/InstallmentScreens.tsx';

/** S15 (EP-038), above the tabs: settle a debt in full (D4, Q5). */
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EarlySettlementScreen id={id} />;
}
