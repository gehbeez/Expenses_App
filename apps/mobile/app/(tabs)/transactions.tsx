import { HistoryScreen } from '../../src/history/HistoryScreen.tsx';

/**
 * S03 (EP-011) as its own tab (R4, Phase 2B); filters are route parameters (S19). The older
 * route under More stays for links that still use it.
 */
export default function TransactionsTab() {
  return <HistoryScreen />;
}
