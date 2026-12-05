import { Suspense } from 'react';
import { HistoryScreen } from '../../../src/history/HistoryScreen.tsx';

// S03 (EP-011): /more/transactions/#q=…&from=…&to=…&type=…&wallet=… (ADR-046).
export default function TransactionsPage() {
  return (
    <Suspense>
      <HistoryScreen />
    </Suspense>
  );
}
