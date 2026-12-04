import { useLocalSearchParams } from 'expo-router';
import { ScheduleScreen } from '../src/debts/InstallmentScreens.tsx';

/** S15 (EP-038), above the tabs: add or plan again a repayment schedule. */
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ScheduleScreen id={id} />;
}
