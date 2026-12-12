import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { MemberBudgetEditorScreen } from '../../../src/budgets/MemberBudgetEditor.tsx';

// S08 member budget (EP-040, D6): /budget/member/ adds, /budget/member/#id=… edits.
export default function MemberBudgetPage() {
  return (
    <Suspense>
      <RecordScope screen="memberBudgetEdit">
        <MemberBudgetEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
