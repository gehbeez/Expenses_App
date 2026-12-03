import { Suspense } from 'react';
import { ChargeScreen } from '../../../src/debts/InstallmentScreens.tsx';

// S15: /debt/charge/?id=… adds a charge to a debt (EP-038, D6).
export default function Page() {
  return (
    <Suspense>
      <ChargeScreen />
    </Suspense>
  );
}
