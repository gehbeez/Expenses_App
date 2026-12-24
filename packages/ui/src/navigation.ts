// Navigation model shared by web and mobile (blueprint §5 and §19): bottom bar on phones,
// sidebar on wide web screens, with the same destinations in the same logical order.
import type { IconName } from './icons.ts';
import type { MessageKey } from './messages/index.ts';

export const SCREEN_IDS = [
  'S01',
  'S02',
  'S03',
  'S04',
  'S05',
  'S06',
  'S07',
  'S08',
  'S09',
  'S10',
  'S11',
  'S12',
  'S13',
  'S14',
  'S15',
  'S16',
  'S17',
  'S18',
  'S19',
  'S20',
  // EP-057: Debt & Installment dashboard.
  'S21',
  // EP-058: Family Spending dashboard; S23 to S27 stay reserved for dashboards.
  'S22',
  // EP-059: Assets dashboard.
  'S23',
  // EP-060: Investment dashboard.
  'S24',
  // EP-061: Events & Trips dashboard; EP-062: price analytics.
  'S25',
  'S26',
  // EP-044: Net worth dashboard.
  'S27',
  // EP-095: savings goals.
  'S28',
  // EP-039: events and tags.
  'S29',
  'S30',
  // EP-045: merchants and products (ADR-053).
  'S31',
  'S32',
  // EP-042 part 1: assets (ADR-019, ADR-023).
  'S33',
  // EP-043: investments, gold holdings and investment wallets (ADR-031).
  'S34',
] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

export interface ScreenInfo {
  id: ScreenId;
  titleKey: MessageKey;
  /** Backlog item that delivers the screen. */
  backlogItem: string;
  release: 'MVP' | 'Later';
}

const SCREEN_BACKLOG: Record<ScreenId, [string, ScreenInfo['release']]> = {
  S01: ['EP-008', 'MVP'],
  S02: ['EP-012', 'MVP'],
  S03: ['EP-011', 'MVP'],
  S04: ['EP-010', 'MVP'],
  S05: ['EP-010', 'MVP'],
  S06: ['EP-009', 'MVP'],
  S07: ['EP-009', 'MVP'],
  S08: ['EP-013', 'MVP'],
  S09: ['EP-013', 'MVP'],
  S10: ['EP-014', 'MVP'],
  S11: ['EP-015', 'MVP'],
  S12: ['EP-015', 'MVP'],
  S13: ['EP-015', 'MVP'],
  S14: ['EP-016', 'MVP'],
  S15: ['EP-016', 'MVP'],
  S16: ['EP-024', 'MVP'],
  S17: ['EP-020', 'MVP'],
  S18: ['EP-017', 'Later'],
  S19: ['EP-011', 'MVP'],
  S20: ['EP-018', 'MVP'],
  S21: ['EP-057', 'MVP'],
  S22: ['EP-058', 'MVP'],
  S23: ['EP-059', 'MVP'],
  S24: ['EP-060', 'MVP'],
  S25: ['EP-061', 'MVP'],
  S26: ['EP-062', 'MVP'],
  S27: ['EP-044', 'MVP'],
  S28: ['EP-095', 'MVP'],
  S29: ['EP-039', 'MVP'],
  S30: ['EP-039', 'MVP'],
  S31: ['EP-045', 'MVP'],
  S32: ['EP-045', 'MVP'],
  S33: ['EP-042', 'MVP'],
  S34: ['EP-043', 'MVP'],
};

export const SCREENS: Record<ScreenId, ScreenInfo> = Object.fromEntries(
  SCREEN_IDS.map((id) => {
    const [backlogItem, release] = SCREEN_BACKLOG[id];
    return [id, { id, titleKey: `screen.${id}` as MessageKey, backlogItem, release }];
  }),
) as Record<ScreenId, ScreenInfo>;

export type TabId = 'home' | 'transactions' | 'add' | 'budget' | 'more';

export interface TabInfo {
  id: TabId;
  /** Path on web; the mobile route has the same name under the tab group. */
  path: string;
  labelKey: MessageKey;
  a11yLabelKey: MessageKey;
  /** Screen shown by the tab; More is a hub without a screen ID. */
  screen: ScreenId | null;
  /** The central Add action is styled as the primary action. */
  primary: boolean;
}

/**
 * Logical order (start to end); RTL mirrors it on screen. R4 (owner, 2026-11-15), built in
 * Phase 2B: Home, Transactions, Add, Budgets, More. Wallets moved to Home and the More hub;
 * their routes are unchanged. Transactions keeps its web route under /more.
 */
export const TABS: readonly TabInfo[] = [
  {
    id: 'home',
    path: '/',
    labelKey: 'nav.home',
    a11yLabelKey: 'nav.home',
    screen: 'S02',
    primary: false,
  },
  {
    id: 'transactions',
    path: '/more/transactions',
    labelKey: 'nav.transactions',
    a11yLabelKey: 'nav.transactions',
    screen: 'S03',
    primary: false,
  },
  {
    id: 'add',
    path: '/add',
    labelKey: 'nav.add',
    a11yLabelKey: 'nav.add.a11y',
    screen: 'S04',
    primary: true,
  },
  {
    id: 'budget',
    path: '/budget',
    labelKey: 'nav.budget',
    a11yLabelKey: 'nav.budget',
    screen: 'S08',
    primary: false,
  },
  {
    id: 'more',
    path: '/more',
    labelKey: 'nav.more',
    a11yLabelKey: 'nav.more',
    screen: null,
    primary: false,
  },
];

/**
 * The tab a web path belongs to: the tab with the longest matching path, so /more/transactions
 * is Transactions, not More. Wallets (no longer a tab, R4) belong to More, where they are listed.
 */
export function tabOfPath(pathname: string): TabInfo['id'] | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/wallets' || path.startsWith('/wallets/')) return 'more';
  let best: TabInfo | null = null;
  for (const tab of TABS) {
    const hit =
      tab.path === '/' ? path === '/' : path === tab.path || path.startsWith(`${tab.path}/`);
    if (hit && (!best || tab.path.length > best.path.length)) best = tab;
  }
  return best?.id ?? null;
}

type MoreItem = { screen: ScreenId; path: string; icon: IconName };

/**
 * The More hub's groups (F-19.11, OD-37; owner, 2026-12-24): every destination that is not a tab,
 * by topic, each dashboard right after its own list. Screen ids and routes are unchanged.
 */
export const MORE_GROUPS: readonly {
  id: 'money' | 'wealth' | 'planning' | 'people' | 'shopping' | 'organize' | 'app';
  titleKey: MessageKey;
  items: readonly MoreItem[];
}[] = [
  {
    id: 'money',
    titleKey: 'more.group.money',
    items: [
      { screen: 'S06', path: '/wallets', icon: 'wallets' },
      { screen: 'S28', path: '/more/goals', icon: 'target' },
      { screen: 'S15', path: '/more/debts', icon: 'money' },
      { screen: 'S21', path: '/more/debt-overview', icon: 'reports' },
      { screen: 'S27', path: '/more/net-worth', icon: 'wallets' },
    ],
  },
  {
    id: 'wealth',
    titleKey: 'more.group.wealth',
    items: [
      { screen: 'S33', path: '/more/assets', icon: 'gem' },
      { screen: 'S23', path: '/more/asset-overview', icon: 'reports' },
      { screen: 'S34', path: '/more/investments', icon: 'chart' },
      { screen: 'S24', path: '/more/investment-overview', icon: 'reports' },
    ],
  },
  {
    id: 'planning',
    titleKey: 'more.group.planning',
    items: [
      { screen: 'S10', path: '/more/statistics', icon: 'reports' },
      { screen: 'S20', path: '/more/recurring', icon: 'recurring' },
      { screen: 'S12', path: '/more/templates', icon: 'template' },
    ],
  },
  {
    id: 'people',
    titleKey: 'more.group.people',
    items: [
      { screen: 'S14', path: '/more/people', icon: 'people' },
      { screen: 'S22', path: '/more/family', icon: 'people' },
      { screen: 'S29', path: '/more/events', icon: 'event' },
      { screen: 'S25', path: '/more/event-overview', icon: 'reports' },
    ],
  },
  {
    id: 'shopping',
    titleKey: 'more.group.shopping',
    items: [
      { screen: 'S31', path: '/more/merchants', icon: 'store' },
      { screen: 'S32', path: '/more/products', icon: 'basket' },
      { screen: 'S26', path: '/more/price-overview', icon: 'chart' },
    ],
  },
  {
    id: 'organize',
    titleKey: 'more.group.organize',
    items: [
      { screen: 'S11', path: '/more/categories', icon: 'folder' },
      { screen: 'S30', path: '/more/tags', icon: 'tag' },
    ],
  },
  {
    id: 'app',
    titleKey: 'more.group.app',
    items: [
      { screen: 'S16', path: '/more/settings', icon: 'settings' },
      { screen: 'S17', path: '/more/sync', icon: 'sync' },
    ],
  },
];

/** Every More destination, in the hub's order. */
export const MORE_ITEMS: readonly MoreItem[] = MORE_GROUPS.flatMap((group) => group.items);

/** The dashboards besides Home (F-15.16): Budgets, Statistics and S21 to S27. */
const DASHBOARD_SCREENS: ReadonlySet<ScreenId> = new Set<ScreenId>([
  'S10',
  'S21',
  'S22',
  'S23',
  'S24',
  'S25',
  'S26',
  'S27',
]);

/**
 * What the app can open on instead of Home (F-15.16; owner, 2026-12-24, D1 to D4): the Budgets
 * tab, then the dashboards in the More hub's order. The path is the same on web and Android.
 */
export const PREFERRED_DASHBOARDS: readonly { screen: ScreenId; path: string }[] = [
  { screen: 'S08', path: '/budget' },
  ...MORE_ITEMS.filter((item) => DASHBOARD_SCREENS.has(item.screen)).map(({ screen, path }) => ({
    screen,
    path,
  })),
];

/** The path of a stored preferred dashboard, or null for Home or a screen this app does not offer. */
export function preferredDashboardPath(screen: string | null | undefined): string | null {
  return PREFERRED_DASHBOARDS.find((d) => d.screen === screen)?.path ?? null;
}

/**
 * Whether the app should still move from Home to the preferred dashboard (F-15.16, D1 and D4).
 * Only when the app started on Home, and only until the first move away from it: a link, a
 * shortcut or a tap that opens another screen first wins, and coming back to Home later stays on
 * Home. One per app run (a page load on web, a process on Android).
 */
let startState: 'undecided' | 'pending' | 'done' = 'undecided';

function isHomePath(path: string): boolean {
  return (path.replace(/\/+$/, '') || '/') === '/';
}

/** Called with the current path on every render of the app's shell. */
export function noteStartPath(path: string): void {
  if (startState === 'undecided') startState = isHomePath(path) ? 'pending' : 'done';
  else if (startState === 'pending' && !isHomePath(path)) startState = 'done';
}

/** True once, when Home has its preferences and the app started on Home; never after. */
export function takeStartRedirect(): boolean {
  const pending = startState === 'pending';
  startState = 'done';
  return pending;
}

/** Tests only: a fresh app run. */
export function resetStartScreen(): void {
  startState = 'undecided';
}
