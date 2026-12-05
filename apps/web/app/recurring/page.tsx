import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { RuleDetailScreen } from '../../src/recurring/RuleDetailScreen.tsx';

// S20 rule detail: /recurring/#id=….
export default function RulePage() {
  return (
    <Suspense>
      <RecordScope screen="ruleDetail">
        <RuleDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
