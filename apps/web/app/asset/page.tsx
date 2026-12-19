import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { AssetDetailScreen } from '../../src/assets/AssetScreens.tsx';

// S33 (EP-042): /asset/#id=… one asset.
export default function AssetDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="assetDetail">
        <AssetDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
