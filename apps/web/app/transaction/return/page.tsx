import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { IncomeReturnScreen } from '../../../src/transactions/IncomeReturnScreen.tsx';

// /transaction/return/#id=… gives back part or all of an income (ADR-050, EP-116).
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="incomeReturn">
        <IncomeReturnScreen />
      </RecordScope>
    </Suspense>
  );
}
