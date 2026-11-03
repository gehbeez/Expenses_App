import { MORE_ITEMS } from '@expense-planner/ui';
import { notFound } from 'next/navigation';
import { PlaceholderScreen } from '../../../src/components/PlaceholderScreen.tsx';

const slugOf = (path: string) => path.slice('/more/'.length);

export const dynamicParams = false;

export function generateStaticParams() {
  return MORE_ITEMS.map((item) => ({ item: slugOf(item.path) }));
}

export default async function MoreItemPage({ params }: { params: Promise<{ item: string }> }) {
  const { item } = await params;
  const match = MORE_ITEMS.find((m) => slugOf(m.path) === item);
  if (!match) notFound();
  return <PlaceholderScreen screen={match.screen} />;
}
