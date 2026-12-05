import { Suspense } from 'react';
import { RecordScope } from '../../../src/navigation/recordIdentity.tsx';
import { PersonEditorScreen } from '../../../src/people/PeopleScreens.tsx';

// S14 (EP-016): /person/edit/ adds a person, #id=… edits one.
export default function PersonEditorPage() {
  return (
    <Suspense>
      <RecordScope screen="personEdit">
        <PersonEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
