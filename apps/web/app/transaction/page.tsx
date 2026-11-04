import { Suspense } from 'react';
import { TransactionDetailScreen } from '../../src/transactions/TransactionDetailScreen.tsx';

// S05: /transaction/?type=transaction|transfer&id=… (static export).
export default function TransactionPage() {
  return (
    <Suspense>
      <TransactionDetailScreen />
    </Suspense>
  );
}
