import { Suspense } from 'react';
import { GoalEditorScreen } from '../../../src/goals/GoalScreens.tsx';

// S28 (EP-095): /goal/edit/ creates a goal, ?id=… edits one.
export default function GoalEditPage() {
  return (
    <Suspense>
      <GoalEditorScreen />
    </Suspense>
  );
}
