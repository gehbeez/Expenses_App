import { useLocalSearchParams } from 'expo-router';
import { TransactionEditorScreen } from '../../src/transactions/TransactionEditorScreen.tsx';
import { requestFromParams } from '../../src/transactions/parts.ts';

/** Add tab: S04 in create mode, optionally for a wallet or as a transfer. */
export default function AddScreen() {
  const params = useLocalSearchParams<{
    type?: string;
    wallet?: string;
    to?: string;
    amount?: string;
  }>();
  return <TransactionEditorScreen request={requestFromParams(params)} inTab />;
}
