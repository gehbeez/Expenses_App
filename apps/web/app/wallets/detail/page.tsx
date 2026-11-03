import { Suspense } from 'react';
import { WalletDetailScreen } from '../../../src/wallets/WalletDetailScreen.tsx';

// The wallet id is a query parameter: a static export cannot pre-render one page per wallet.
export default function WalletDetailPage() {
  return (
    <Suspense>
      <WalletDetailScreen />
    </Suspense>
  );
}
