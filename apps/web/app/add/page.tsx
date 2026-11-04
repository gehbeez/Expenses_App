import { Suspense } from 'react';
import { TransactionEditorScreen } from '../../src/transactions/TransactionEditorScreen.tsx';

// S04: create by default; ?edit= or ?duplicate= open an existing entry (static export).
export default function AddPage() {
  return (
    <Suspense>
      <TransactionEditorScreen />
    </Suspense>
  );
}
