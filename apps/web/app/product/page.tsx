import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { ProductDetailScreen } from '../../src/merchants/ProductScreens.tsx';

// EP-045: /product/#id=… one product.
export default function ProductDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="productDetail">
        <ProductDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
