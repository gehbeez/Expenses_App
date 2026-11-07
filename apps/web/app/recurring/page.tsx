import { Suspense } from 'react';
import { RuleDetailScreen } from '../../src/recurring/RuleDetailScreen.tsx';

// S20 rule detail: /recurring/?id=… (static export).
export default function RulePage() {
  return (
    <Suspense>
      <RuleDetailScreen />
    </Suspense>
  );
}
