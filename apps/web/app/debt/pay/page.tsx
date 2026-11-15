import { Suspense } from 'react';
import { PaymentScreen } from '../../../src/debts/DebtScreens.tsx';

// S15 (EP-016): /debt/pay/?id=… records a payment.
export default function PaymentPage() {
  return (
    <Suspense>
      <PaymentScreen />
    </Suspense>
  );
}
