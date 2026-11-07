import { Suspense } from 'react';
import { RuleEditorScreen } from '../../../src/recurring/RuleEditorScreen.tsx';

// S20 rule editor: new, ?id= edits, ?template= / ?entry= / ?draft= for "Make recurring".
export default function RuleEditorPage() {
  return (
    <Suspense>
      <RuleEditorScreen />
    </Suspense>
  );
}
