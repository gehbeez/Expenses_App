import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { RuleEditorScreen } from '../../../src/recurring/RuleEditorScreen.tsx';

// S20 rule editor: new, #id= edits, #template= / #entry= / #draft= for "Make recurring"
// (ADR-046). The screen starts again for each request (RecordScope, ADR-047).
export default function RuleEditorPage() {
  return (
    <Suspense>
      <RecordScope screen="ruleEdit">
        <RuleEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
