import { useLocalSearchParams } from 'expo-router';
import { RuleEditorScreen } from '../src/recurring/RuleEditorScreen.tsx';

/** S20 rule editor, above the tabs: new, ?id= edits, ?template= / ?entry= / ?draft= for "Make recurring". */
export default function RecurringEditRoute() {
  const params = useLocalSearchParams<{
    id?: string;
    template?: string;
    entry?: string;
    draft?: string;
  }>();
  return <RuleEditorScreen params={params} />;
}
