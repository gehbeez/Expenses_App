import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { ScheduleScreen } from '../../../src/debts/InstallmentScreens.tsx';

// S15: /debt/schedule/#id=… adds or plans again a repayment schedule (EP-038).
export default function Page() {
  return (
    <Suspense>
      <RecordScope screen="debtSchedule">
        <ScheduleScreen />
      </RecordScope>
    </Suspense>
  );
}
