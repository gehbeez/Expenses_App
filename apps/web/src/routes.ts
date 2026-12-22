import { MORE_ITEMS, TABS } from '@expense-planner/ui';

/**
 * Every screen of the app, with the trailing slash of the static export. Their route files
 * are prefetched while online so that moving between screens keeps working offline for the
 * rest of the session (EP-010). The service worker (EP-031) also keeps them for the next visit.
 */
export const APP_ROUTES: readonly string[] = [
  ...TABS.map((t) => t.path),
  ...MORE_ITEMS.map((m) => m.path),
  '/wallets/new',
  '/wallets/detail',
  '/transaction',
  // EP-116: return an income (ADR-050).
  '/transaction/return',
  // EP-017: S18 receipt.
  '/transaction/receipt',
  '/template',
  '/budget/edit',
  // EP-040: the member budget form (S08).
  '/budget/member',
  '/recurring',
  '/recurring/edit',
  '/more/settings/rates',
  '/more/settings/lock',
  // EP-033: reminders on this device.
  '/more/settings/reminders',
  '/more/settings/data',
  '/more/settings/backup',
  '/more/settings/storage',
  '/more/settings/privacy',
  '/more/settings/reset',
  '/more/sync/review',
  '/debt',
  '/debt/edit',
  '/debt/pay',
  // EP-038 PR C: installments.
  '/debt/installments',
  '/debt/schedule',
  '/debt/settle',
  '/debt/charge',
  // Batch 10 PR B: Return of an installment purchase (ADR-048).
  '/debt/return',
  // EP-113: return a paid charge on money lent (ADR-049).
  '/debt/charge-return',
  '/person',
  '/person/edit',
  // EP-095: S28 goal detail and form (the list is a More item).
  '/goal',
  '/goal/edit',
  // EP-039: S29 event detail and form (the list is a More item).
  '/event',
  '/event/edit',
  // EP-045: S31 merchant and S32 product detail and forms (the lists are More items).
  '/merchant',
  '/merchant/edit',
  '/product',
  '/product/edit',
  // EP-042: S33 asset detail and form (the list is a More item).
  '/asset',
  '/asset/edit',
  // EP-043: gold holding detail and its buy and sell form (S34 is a More item).
  '/holding',
  '/holding/trade',
].map((path) => (path === '/' ? '/' : `${path}/`));
