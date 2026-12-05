import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { DebtEditorScreen } from '../../../src/debts/DebtScreens.tsx';

// S15 (EP-016): /debt/edit/ creates a debt, #id=… edits it.
export default function DebtEditorPage() {
  return (
    <Suspense>
      <RecordScope screen="debtEdit">
        <DebtEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
