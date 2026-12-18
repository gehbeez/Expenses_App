import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { MerchantEditorScreen } from '../../../src/merchants/MerchantScreens.tsx';

// EP-045: /merchant/edit/ adds a merchant, /merchant/edit/#id=… edits one.
export default function MerchantEditPage() {
  return (
    <Suspense>
      <RecordScope screen="merchantEdit">
        <MerchantEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
