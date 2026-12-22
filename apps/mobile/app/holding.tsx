import { useLocalSearchParams } from 'expo-router';
import { HoldingDetailScreen } from '../src/investments/InvestmentScreens.tsx';

/** S34 (EP-043), above the tabs: one gold holding. */
export default function HoldingRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HoldingDetailScreen id={id} />;
}
