import { useLocalSearchParams } from 'expo-router';
import { ChargeScreen } from '../src/debts/InstallmentScreens.tsx';

/** S15 (EP-038), above the tabs: add a charge to a debt (D6). */
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ChargeScreen id={id} />;
}
