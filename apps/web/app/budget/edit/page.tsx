import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { BudgetEditorScreen } from '../../../src/budgets/BudgetEditorScreen.tsx';

// S09 (EP-013): /budget/edit/ creates, /budget/edit/#id=… edits.
export default function BudgetEditPage() {
  return (
    <Suspense>
      <RecordScope screen="budgetEdit">
        <BudgetEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
