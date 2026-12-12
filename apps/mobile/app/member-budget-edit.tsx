import { useLocalSearchParams } from 'expo-router';
import { MemberBudgetEditorScreen } from '../src/budgets/MemberBudgets.tsx';

/** EP-040 member budget form (S08), above the tabs: no id adds one, an id edits one. */
export default function MemberBudgetEditRoute() {
  const { id, person } = useLocalSearchParams<{ id?: string; person?: string }>();
  return <MemberBudgetEditorScreen id={id ?? null} personId={person ?? null} />;
}
