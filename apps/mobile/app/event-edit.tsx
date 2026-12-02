import { useLocalSearchParams } from 'expo-router';
import { EventEditorScreen } from '../src/events/EventScreens.tsx';

/** S29 (EP-039), above the tabs: no id adds an event, an id edits one. */
export default function EventEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <EventEditorScreen id={id ?? null} />;
}
