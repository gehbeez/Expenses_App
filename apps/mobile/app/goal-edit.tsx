import { useLocalSearchParams } from 'expo-router';
import { GoalEditorScreen } from '../src/goals/GoalScreens.tsx';

/** S28 (EP-095), above the tabs: no id adds a goal, an id edits one. */
export default function GoalEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <GoalEditorScreen id={id ?? null} />;
}
