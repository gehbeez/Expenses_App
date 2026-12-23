/**
 * EP-107 (ADR-046): web screens that carry parameters get their address only from
 * `screenHref` (apps/web/src/navigation/). A hand-written `?…` or `#…` address to one of them
 * is refused, so no link slips back to the query string, which fails offline. A screen's path
 * is added here when it is migrated, as in apps/web/src/navigation/screens.ts.
 */
const MIGRATED = [
  'wallets/detail',
  'transaction',
  'debt',
  'debt/edit',
  'debt/pay',
  'debt/schedule',
  'debt/settle',
  'debt/charge',
  'debt/return',
  'debt/charge-return',
  'debt/installments',
  'person',
  'person/edit',
  'goal',
  'goal/edit',
  'event',
  'event/edit',
  'template',
  'budget/edit',
  'budget/member',
  'recurring',
  'add',
  'recurring/edit',
  'more/transactions',
  'more/recurring',
  // EP-043: gold holding detail and its buy and sell form.
  'holding',
  'holding/trade',
  // Batch 14, PR 14-3: dashboards keep their filters in the address.
  'budget',
  'more/statistics',
  'more/debt-overview',
  'more/asset-overview',
  'more/investment-overview',
  'more/net-worth',
  'more/event-overview',
  'more/price-overview',
];
const pattern = `/^\\/(${MIGRATED.map((p) => p.replace('/', '\\/')).join('|')})\\/?[?#]/`;
const message =
  'EP-107 (ADR-046): build this address with screenHref from src/navigation/, not by hand.';

export default [
  {
    files: ['apps/web/src/**/*.{ts,tsx}', 'apps/web/app/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/navigation/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `TemplateElement[value.raw=${pattern}]`, message },
        { selector: `Literal[value=${pattern}]`, message },
      ],
    },
  },
];
