import { useLocalSearchParams } from 'expo-router';
import { ChargeReturnScreen } from '../src/debts/ChargeReturnScreen.tsx';

/** ADR-049 (EP-113), above the tabs: return a paid charge on money lent; `id` is the debt. */
export default function Route() {
  const { id, charge } = useLocalSearchParams<{ id: string; charge: string }>();
  return <ChargeReturnScreen id={id} chargeId={charge} />;
}
