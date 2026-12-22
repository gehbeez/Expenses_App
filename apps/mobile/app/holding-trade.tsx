import { useLocalSearchParams } from 'expo-router';
import { TradeScreen } from '../src/investments/InvestmentScreens.tsx';

/** S34 (EP-043), above the tabs: buy gold (a new holding or more of one) or sell from one. */
export default function HoldingTradeRoute() {
  const { side, id } = useLocalSearchParams<{ side?: string; id?: string }>();
  return <TradeScreen side={side === 'sell' ? 'sell' : 'buy'} id={id ?? null} />;
}
