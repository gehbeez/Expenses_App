import { MORE_ITEMS } from '@expense-planner/ui';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { PlaceholderScreen } from '../../../src/components/PlaceholderScreen.tsx';

export default function MoreItemScreen() {
  const { item } = useLocalSearchParams<{ item: string }>();
  const match = MORE_ITEMS.find((m) => m.path === `/more/${item}`);
  if (!match) return <Redirect href="/more" />;
  return <PlaceholderScreen screen={match.screen} />;
}
