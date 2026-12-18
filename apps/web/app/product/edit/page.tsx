import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { ProductEditorScreen } from '../../../src/merchants/ProductScreens.tsx';

// EP-045: /product/edit/ adds a product, /product/edit/#id=… edits one.
export default function ProductEditPage() {
  return (
    <Suspense>
      <RecordScope screen="productEdit">
        <ProductEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
