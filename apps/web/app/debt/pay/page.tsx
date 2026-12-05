import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { PaymentScreen } from '../../../src/debts/DebtScreens.tsx';

// S15 (EP-016): /debt/pay/#id=… records a payment.
export default function PaymentPage() {
  return (
    <Suspense>
      <RecordScope screen="debtPay">
        <PaymentScreen />
      </RecordScope>
    </Suspense>
  );
}
