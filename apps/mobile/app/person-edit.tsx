import { useLocalSearchParams } from 'expo-router';
import { PersonEditorScreen } from '../src/people/PeopleScreens.tsx';

/** S14 (EP-016), above the tabs: no id adds a person, an id edits one. */
export default function PersonEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <PersonEditorScreen id={id ?? null} />;
}
