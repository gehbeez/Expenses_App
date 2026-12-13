import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { ChargeReturnScreen } from '../../../src/debts/ChargeReturnScreen.tsx';

// /debt/charge-return/#id=…&charge=… gives back a paid charge on money lent (ADR-049, EP-113).
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="debtChargeReturn">
        <ChargeReturnScreen />
      </RecordScope>
    </Suspense>
  );
}
