import { Suspense } from 'react';
import { DebtEditorScreen } from '../../../src/debts/DebtScreens.tsx';

// S15 (EP-016): /debt/edit/ creates a debt, ?id=… edits it.
export default function DebtEditorPage() {
  return (
    <Suspense>
      <DebtEditorScreen />
    </Suspense>
  );
}
