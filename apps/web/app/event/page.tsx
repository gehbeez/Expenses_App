import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { EventDetailScreen } from '../../src/events/EventScreens.tsx';

// S29 (EP-039): /event/#id=… one event.
export default function EventDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="eventDetail">
        <EventDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
