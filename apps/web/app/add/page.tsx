import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { TransactionEditorScreen } from '../../src/transactions/TransactionEditorScreen.tsx';

// S04: /add/#type=…, #edit=transaction:…, #duplicate=…, #occurrence=…, #type=refund&of=…
// (ADR-046). The screen starts again for each request (RecordScope, ADR-047).
export default function AddPage() {
  return (
    <Suspense>
      <RecordScope screen="add">
        <TransactionEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
