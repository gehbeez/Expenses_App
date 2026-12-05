import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { GoalDetailScreen } from '../../src/goals/GoalScreens.tsx';

// S28 (EP-095): /goal/#id=… one goal.
export default function GoalDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="goalDetail">
        <GoalDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
