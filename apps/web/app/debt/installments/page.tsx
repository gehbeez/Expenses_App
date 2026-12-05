import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { InstallmentPurchaseScreen } from '../../../src/debts/InstallmentScreens.tsx';

// S15: /debt/installments/ buys in installments (EP-038), optionally prefilled from S04.
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="debtInstallments">
        <InstallmentPurchaseScreen />
      </RecordScope>
    </Suspense>
  );
}
