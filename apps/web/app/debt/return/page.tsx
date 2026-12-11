import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { ReturnScreen } from '../../../src/debts/ReturnScreen.tsx';

// /debt/return/#id=… returns part or all of an installment purchase (ADR-048, EP-104).
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="debtReturn">
        <ReturnScreen />
      </RecordScope>
    </Suspense>
  );
}
