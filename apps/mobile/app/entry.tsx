import { useLocalSearchParams } from 'expo-router';
import { TransactionEditorScreen } from '../src/transactions/TransactionEditorScreen.tsx';
import { RefundEditorScreen } from '../src/refunds/RefundScreens.tsx';
import { refundRequestFromParams, requestFromParams } from '../src/transactions/parts.ts';

/** S04 for editing or duplicating an entry, above the tabs. */
export default function EntryEditorScreen() {
  const params = useLocalSearchParams<{ action?: string; type?: string; id?: string }>();
  const refund = refundRequestFromParams(params);
  if (refund) return <RefundEditorScreen request={refund} />;
  return <TransactionEditorScreen request={requestFromParams(params)} />;
}
