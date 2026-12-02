import { useLocalSearchParams } from 'expo-router';
import { EventDetailScreen } from '../src/events/EventScreens.tsx';

/** S29 (EP-039), above the tabs: one event. */
export default function EventRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EventDetailScreen id={id} />;
}
