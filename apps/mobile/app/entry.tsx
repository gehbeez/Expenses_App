import { useLocalSearchParams } from 'expo-router';
import { TransactionEditorScreen } from '../src/transactions/TransactionEditorScreen.tsx';
import { requestFromParams } from '../src/transactions/parts.ts';

/** S04 for editing or duplicating an entry, above the tabs. */
export default function EntryEditorScreen() {
  const params = useLocalSearchParams<{ action?: string; type?: string; id?: string }>();
  return <TransactionEditorScreen request={requestFromParams(params)} />;
}
