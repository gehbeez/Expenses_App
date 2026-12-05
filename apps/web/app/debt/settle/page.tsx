import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { EarlySettlementScreen } from '../../../src/debts/InstallmentScreens.tsx';

// S15: /debt/settle/#id=… settles a debt in full (EP-038, D4, Q5).
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="debtSettle">
        <EarlySettlementScreen />
      </RecordScope>
    </Suspense>
  );
}
