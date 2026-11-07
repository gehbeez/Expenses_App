import { Suspense } from 'react';
import { RecurringScreen } from '../../../src/recurring/RecurringScreen.tsx';

// S20 (EP-018): rules and pending dates; ?tab=upcoming shows Upcoming (EP-032).
export default function RecurringPage() {
  return (
    <Suspense>
      <RecurringScreen />
    </Suspense>
  );
}
