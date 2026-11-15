import { Suspense } from 'react';
import { DebtDetailScreen } from '../../src/debts/DebtScreens.tsx';

// S15 (EP-016): /debt/?id=… one debt and its payments.
export default function DebtDetailPage() {
  return (
    <Suspense>
      <DebtDetailScreen />
    </Suspense>
  );
}
