import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { HoldingDetailScreen } from '../../src/investments/HoldingScreens.tsx';

// S34 (EP-043): /holding/#id=… one gold holding.
export default function HoldingDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="holdingDetail">
        <HoldingDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
