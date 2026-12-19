import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { AssetEditorScreen } from '../../../src/assets/AssetScreens.tsx';

// S33 (EP-042): /asset/edit/ adds an asset, #id=… edits one.
export default function AssetEditPage() {
  return (
    <Suspense>
      <RecordScope screen="assetEdit">
        <AssetEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
