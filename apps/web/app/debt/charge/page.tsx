import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { ChargeScreen } from '../../../src/debts/InstallmentScreens.tsx';

// S15: /debt/charge/#id=… adds a charge to a debt (EP-038, D6).
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="debtCharge">
        <ChargeScreen />
      </RecordScope>
    </Suspense>
  );
}
