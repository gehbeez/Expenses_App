import { useLocalSearchParams } from 'expo-router';
import { DebtEditorScreen } from '../src/debts/DebtScreens.tsx';

/** S15 (EP-016), above the tabs: no id creates a debt, an id edits one. */
export default function DebtEditRoute() {
  const { id, person, direction } = useLocalSearchParams<{
    id?: string;
    person?: string;
    direction?: string;
  }>();
  return (
    <DebtEditorScreen id={id ?? null} personId={person ?? null} direction={direction ?? null} />
  );
}
