import { Suspense } from 'react';
import { GoalDetailScreen } from '../../src/goals/GoalScreens.tsx';

// S28 (EP-095): /goal/?id=… one goal.
export default function GoalDetailPage() {
  return (
    <Suspense>
      <GoalDetailScreen />
    </Suspense>
  );
}
