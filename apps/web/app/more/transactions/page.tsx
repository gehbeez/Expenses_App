import { Suspense } from 'react';
import { HistoryScreen } from '../../../src/history/HistoryScreen.tsx';

// S03 (EP-011): /more/transactions/?q=…&from=…&to=…&type=…&wallet=… (static export).
export default function TransactionsPage() {
  return (
    <Suspense>
      <HistoryScreen />
    </Suspense>
  );
}
