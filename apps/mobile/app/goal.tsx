import { useLocalSearchParams } from 'expo-router';
import { GoalDetailScreen } from '../src/goals/GoalScreens.tsx';

/** S28 (EP-095), above the tabs: one goal. */
export default function GoalRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <GoalDetailScreen id={id} />;
}
