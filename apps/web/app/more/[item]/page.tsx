import { MORE_ITEMS } from '@expense-planner/ui';
import { notFound } from 'next/navigation';
import { PlaceholderScreen } from '../../../src/components/PlaceholderScreen.tsx';

const slugOf = (path: string) => path.slice('/more/'.length);

export const dynamicParams = false;

/** Screens with their own route are left out (S03 EP-011; S11, S12 EP-015; S10 EP-014; S20; S16 EP-024). */
const OWN_ROUTES = new Set([
  'transactions',
  'categories',
  'templates',
  'statistics',
  'recurring',
  'settings',
]);

export function generateStaticParams() {
  return MORE_ITEMS.map((item) => ({ item: slugOf(item.path) })).filter(
    (p) => !OWN_ROUTES.has(p.item),
  );
}

export default async function MoreItemPage({ params }: { params: Promise<{ item: string }> }) {
  const { item } = await params;
  const match = MORE_ITEMS.find((m) => slugOf(m.path) === item && !OWN_ROUTES.has(item));
  if (!match) notFound();
  return <PlaceholderScreen screen={match.screen} />;
}
