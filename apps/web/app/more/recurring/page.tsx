import { Suspense } from 'react';
import { RecurringScreen } from '../../../src/recurring/RecurringScreen.tsx';

// S20 (EP-018): rules and pending dates; #tab=upcoming or #tab=calendar (ADR-046).
export default function RecurringPage() {
  return (
    <Suspense>
      <RecurringScreen />
    </Suspense>
  );
}
