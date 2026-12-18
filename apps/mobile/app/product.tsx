import { useLocalSearchParams } from 'expo-router';
import { ProductDetailScreen } from '../src/merchants/ProductScreens.tsx';

/** S32 (EP-045), above the tabs: one product. */
export default function ProductRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProductDetailScreen id={id} />;
}
