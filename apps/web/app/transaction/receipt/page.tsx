import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { ReceiptScreen } from '../../../src/transactions/ReceiptScreen.tsx';

// S18: /transaction/receipt/#id=… is the receipt of an expense, or of its purchase (EP-017).
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="receipt">
        <ReceiptScreen />
      </RecordScope>
    </Suspense>
  );
}
