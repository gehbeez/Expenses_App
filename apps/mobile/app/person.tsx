import { useLocalSearchParams } from 'expo-router';
import { PersonDetailScreen } from '../src/people/PeopleScreens.tsx';

/** S14 (EP-016), above the tabs: one person. */
export default function PersonRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PersonDetailScreen id={id} />;
}
