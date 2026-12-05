import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { WalletDetailScreen } from '../../../src/wallets/WalletDetailScreen.tsx';

// S07: /wallets/detail/#id=… (ADR-046). The screen starts again for each wallet (RecordScope).
export default function WalletDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="walletDetail">
        <WalletDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
