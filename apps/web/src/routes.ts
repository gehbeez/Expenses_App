import { MORE_ITEMS, TABS } from '@expense-planner/ui';

/**
 * Every screen of the app, with the trailing slash of the static export. Their route files
 * are prefetched while online so that moving between screens keeps working offline for the
 * rest of the session (EP-010); opening the app offline needs EP-031.
 */
export const APP_ROUTES: readonly string[] = [
  ...TABS.map((t) => t.path),
  ...MORE_ITEMS.map((m) => m.path),
  '/wallets/new',
  '/wallets/detail',
  '/transaction',
  '/template',
  '/budget/edit',
  '/recurring',
  '/recurring/edit',
].map((path) => (path === '/' ? '/' : `${path}/`));
