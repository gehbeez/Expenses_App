import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { PersonDetailScreen } from '../../src/people/PeopleScreens.tsx';

// S14 (EP-016): /person/#id=… one person.
export default function PersonDetailPage() {
  return (
    <Suspense>
      <RecordScope screen="personDetail">
        <PersonDetailScreen />
      </RecordScope>
    </Suspense>
  );
}
