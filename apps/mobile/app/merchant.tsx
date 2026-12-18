import { useLocalSearchParams } from 'expo-router';
import { MerchantDetailScreen } from '../src/merchants/MerchantScreens.tsx';

/** S31 (EP-045), above the tabs: one merchant. */
export default function MerchantRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <MerchantDetailScreen id={id} />;
}
