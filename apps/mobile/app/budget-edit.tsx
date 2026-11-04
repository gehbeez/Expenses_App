import { useLocalSearchParams } from 'expo-router';
import { BudgetEditorScreen } from '../src/budgets/BudgetEditorScreen.tsx';

/** S09 (EP-013), above the tabs: no id creates a budget, an id edits one. */
export default function BudgetEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <BudgetEditorScreen id={id ?? null} />;
}
