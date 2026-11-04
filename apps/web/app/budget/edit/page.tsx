import { Suspense } from 'react';
import { BudgetEditorScreen } from '../../../src/budgets/BudgetEditorScreen.tsx';

// S09 (EP-013): /budget/edit/ creates, /budget/edit/?id=… edits (static export).
export default function BudgetEditPage() {
  return (
    <Suspense>
      <BudgetEditorScreen />
    </Suspense>
  );
}
