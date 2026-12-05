import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { TransactionDetailScreen } from '../../src/transactions/TransactionDetailScreen.tsx';

// S05: /transaction/#type=transaction|transfer|refund&id=… (ADR-046). The screen starts again
// for each record (RecordScope).
export default function TransactionPage() {
  return (
    <Suspense>
      <RecordScope screen="transaction">
        <TransactionDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
