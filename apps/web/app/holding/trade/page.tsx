import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { TradeScreen } from '../../../src/investments/HoldingScreens.tsx';

// S34 (EP-043): /holding/trade/#side=buy|sell&id=… buy into or sell from a holding.
export default function HoldingTradePage() {
  return (
    <Suspense>
      <RecordScope screen="holdingTrade">
        <TradeScreen />
      </RecordScope>
    </Suspense>
  );
}
