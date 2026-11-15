// Navigation model shared by web and mobile (blueprint §5 and §19): bottom bar on phones,
// sidebar on wide web screens, with the same destinations in the same logical order.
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
};

export const SCREENS: Record<ScreenId, ScreenInfo> = Object.fromEntries(
  SCREEN_IDS.map((id) => {
    const [backlogItem, release] = SCREEN_BACKLOG[id];
    return [id, { id, titleKey: `screen.${id}` as MessageKey, backlogItem, release }];
  }),
) as Record<ScreenId, ScreenInfo>;

export type TabId = 'home' | 'budget' | 'add' | 'wallets' | 'more';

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

/** Logical order (start to end); RTL mirrors it on screen. */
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
    id: 'budget',
    path: '/budget',
    labelKey: 'nav.budget',
    a11yLabelKey: 'nav.budget',
    screen: 'S08',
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
    id: 'wallets',
    path: '/wallets',
    labelKey: 'nav.wallets',
    a11yLabelKey: 'nav.wallets',
    screen: 'S06',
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

/** Destinations listed on the More hub, each with its own route. */
export const MORE_ITEMS: readonly { screen: ScreenId; path: string }[] = [
  { screen: 'S10', path: '/more/statistics' },
  { screen: 'S03', path: '/more/transactions' },
  { screen: 'S11', path: '/more/categories' },
  { screen: 'S12', path: '/more/templates' },
  { screen: 'S20', path: '/more/recurring' },
  { screen: 'S15', path: '/more/debts' },
  { screen: 'S14', path: '/more/people' },
  { screen: 'S16', path: '/more/settings' },
  { screen: 'S17', path: '/more/sync' },
];
