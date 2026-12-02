import { Suspense } from 'react';
import { EventEditorScreen } from '../../../src/events/EventScreens.tsx';

// S29 (EP-039): /event/edit/ a new event, /event/edit/?id=… an existing one.
export default function EventEditPage() {
  return (
    <Suspense>
      <EventEditorScreen />
    </Suspense>
  );
}
