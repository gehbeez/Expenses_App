import { useLocalSearchParams } from 'expo-router';
import { WalletDetailScreen } from '../../../src/wallets/WalletDetailScreen.tsx';

export default function WalletRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WalletDetailScreen id={id} />;
}
