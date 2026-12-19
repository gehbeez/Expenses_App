import { useLocalSearchParams } from 'expo-router';
import { AssetDetailScreen } from '../src/assets/AssetScreens.tsx';

/** S33 (EP-042), above the tabs: one asset. */
export default function AssetRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AssetDetailScreen id={id} />;
}
