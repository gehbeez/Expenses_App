import { Suspense } from 'react';
import { EventDetailScreen } from '../../src/events/EventScreens.tsx';

// S29 (EP-039): /event/?id=… one event.
export default function EventDetailPage() {
  return (
    <Suspense>
      <EventDetailScreen />
    </Suspense>
  );
}
