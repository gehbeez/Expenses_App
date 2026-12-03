import { Suspense } from 'react';
import { EarlySettlementScreen } from '../../../src/debts/InstallmentScreens.tsx';

// S15: /debt/settle/?id=… settles a debt in full (EP-038, D4, Q5).
export default function Page() {
  return (
    <Suspense>
      <EarlySettlementScreen />
    </Suspense>
  );
}
