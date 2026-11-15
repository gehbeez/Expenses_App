import { Suspense } from 'react';
import { PersonDetailScreen } from '../../src/people/PeopleScreens.tsx';

// S14 (EP-016): /person/?id=… one person.
export default function PersonDetailPage() {
  return (
    <Suspense>
      <PersonDetailScreen />
    </Suspense>
  );
}
