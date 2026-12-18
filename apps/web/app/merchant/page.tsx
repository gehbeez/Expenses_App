import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { MerchantDetailScreen } from '../../src/merchants/MerchantScreens.tsx';

// EP-045: /merchant/#id=… one merchant.
export default function MerchantDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="merchantDetail">
        <MerchantDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
