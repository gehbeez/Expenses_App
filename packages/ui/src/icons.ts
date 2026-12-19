// One icon set for navigation, actions and categories (EP-073, taken over by EP-088; ADR-040).
// This file is platform-free: it names icons, and each app maps a name to its Lucide
// component (lucide-react on web, lucide-react-native on Android). Icons never carry meaning
// alone: every icon sits beside a text label or has a spoken name.
import type { ColorScheme } from './tokens.ts';

export const ICON_NAMES = [
  // Navigation and actions
  'home',
  'transactions',
  'add',
  'budgets',
  'wallets',
  'more',
  'reports',
  'settings',
  'search',
  'filter',
  'close',
  'back',
  'forward',
  'chevronDown',
  'chevronUp',
  'check',
  'calendar',
  'edit',
  'trash',
  'income',
  'expense',
  'transfer',
  'refund',
  'recurring',
  'template',
  'sync',
  'lock',
  'download',
  'alert',
  'info',
  'empty',
  // Settings
  'language',
  'theme',
  'percent',
  'shield',
  'storage',
  'backup',
  'install',
  'spreadsheet',
  // Photos (EP-094)
  'camera',
  'image',
  'zoomIn',
  'zoomOut',
  // Savings goals (EP-095)
  'target',
  // Reminders (EP-033)
  'bell',
  // Template favourites (EP-065)
  'star',
  // Tags and events (EP-039)
  'tag',
  'event',
  // Wallet types
  'cash',
  'bank',
  'card',
  'wallet',
  // Categories
  'basket',
  'restaurant',
  'coffee',
  'bus',
  'fuel',
  'house',
  'bolt',
  'phone',
  'heart',
  'school',
  'bag',
  'ticket',
  'plane',
  'people',
  'gift',
  'receipt',
  'dots',
  'briefcase',
  'store',
  'chart',
  'money',
  'paw',
  'film',
  'folder',
  // EP-042: S33 assets and their kinds (property uses 'house').
  'gem',
  'car',
  'landPlot',
  'package',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/**
 * Icons that point along the reading direction and so mirror in Arabic. Others (a clock, a
 * cart) never mirror.
 */
export const DIRECTIONAL_ICONS: ReadonlySet<IconName> = new Set<IconName>([
  'back',
  'forward',
  'transactions',
  'transfer',
]);

/** Built-in categories store an icon name (EP-007); these are the names they use. */
const STORED_NAME_TO_ICON: Readonly<Record<string, IconName>> = {
  basket: 'basket',
  restaurant: 'restaurant',
  bus: 'bus',
  fuel: 'fuel',
  home: 'house',
  bolt: 'bolt',
  phone: 'phone',
  heart: 'heart',
  school: 'school',
  bag: 'bag',
  ticket: 'ticket',
  plane: 'plane',
  people: 'people',
  gift: 'gift',
  receipt: 'receipt',
  dots: 'dots',
  briefcase: 'briefcase',
  store: 'store',
  chart: 'chart',
};

/** Icons a user can pick on S11 are emoji today (categoryStyle.ts); each has an icon twin. */
const EMOJI_TO_ICON: Readonly<Record<string, IconName>> = {
  '🛒': 'basket',
  '🍽️': 'restaurant',
  '☕': 'coffee',
  '🚗': 'bus',
  '🏠': 'house',
  '🩺': 'heart',
  '🎓': 'school',
  '🎁': 'gift',
  '✈️': 'plane',
  '📱': 'phone',
  '🧾': 'receipt',
  '💰': 'money',
  '💼': 'briefcase',
  '👪': 'people',
  '🎬': 'film',
  '🐾': 'paw',
};

/**
 * The icon to draw for a category's stored icon value. Nothing stored changes: this only
 * reads the value. Unknown or empty values fall back to a folder.
 */
export function categoryIconName(stored: string | null | undefined): IconName {
  if (!stored) return 'folder';
  return STORED_NAME_TO_ICON[stored] ?? EMOJI_TO_ICON[stored] ?? 'folder';
}

/** Icon for each wallet type (contracts WalletType). */
export function walletIconName(type: string): IconName {
  switch (type) {
    case 'cash':
      return 'cash';
    case 'bank':
      return 'bank';
    case 'credit':
      return 'card';
    default:
      return 'wallet';
  }
}

export interface TintPair {
  /** Badge background. */
  bg: string;
  /** Icon colour on the badge: at least 3:1 on `bg` (non-text, WCAG 1.4.11). */
  fg: string;
}

/**
 * Category badge tints: one hue per category, chosen from its icon so the same category
 * always looks the same. Designed per theme, not inverted. A presentation choice only; the
 * category's stored colour (S11) is not changed.
 */
export const CATEGORY_TINTS: Record<ColorScheme, readonly TintPair[]> = {
  light: [
    { bg: '#FBF1D9', fg: '#8A6512' }, // gold
    { bg: '#E3ECFB', fg: '#1D4ED8' }, // blue
    { bg: '#EEE8FB', fg: '#6D28D9' }, // violet
    { bg: '#E3F4EB', fg: '#0E7A4C' }, // green
    { bg: '#FCE8EE', fg: '#B4234E' }, // rose
    { bg: '#E0F3F3', fg: '#0F6E6E' }, // teal
    { bg: '#FDEBDD', fg: '#B4470E' }, // orange
    { bg: '#EBEEF3', fg: '#3F4B5F' }, // slate
  ],
  dark: [
    { bg: '#3A3016', fg: '#F0CB6E' },
    { bg: '#1B2E52', fg: '#8FB4FF' },
    { bg: '#2C2350', fg: '#C4B1FF' },
    { bg: '#123A2B', fg: '#6FDBA8' },
    { bg: '#3E1D2A', fg: '#FF9DBA' },
    { bg: '#0F3838', fg: '#6ED9D6' },
    { bg: '#40271A', fg: '#FFB078' },
    { bg: '#26303F', fg: '#B9C4D4' },
  ],
};

const ICON_TINT: Partial<Record<IconName, number>> = {
  basket: 0,
  bus: 1,
  fuel: 1,
  plane: 1,
  bolt: 2,
  receipt: 2,
  phone: 2,
  heart: 3,
  briefcase: 3,
  money: 3,
  chart: 3,
  restaurant: 4,
  coffee: 4,
  gift: 4,
  house: 5,
  school: 5,
  store: 5,
  bag: 6,
  ticket: 6,
  film: 6,
  people: 7,
  paw: 7,
  dots: 7,
  folder: 7,
};

/** Index into CATEGORY_TINTS for a category icon; the same in both themes. */
export function categoryTintIndex(icon: IconName): number {
  return ICON_TINT[icon] ?? 7;
}

/** Badge tint for a category icon, in the given theme. */
export function categoryTint(icon: IconName, scheme: ColorScheme): TintPair {
  const tints = CATEGORY_TINTS[scheme];
  return tints[categoryTintIndex(icon)] ?? tints[7]!;
}
