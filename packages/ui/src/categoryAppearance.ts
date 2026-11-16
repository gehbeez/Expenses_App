// How a category looks (ADR-040, point 5; owner, 2026-11-16): in the colour chosen on S11,
// everywhere it appears. Each S11 colour has a designed rendering per theme, so stored values
// never change and contrast always holds. Without a colour: the main category's colour, then
// a tint chosen from the icon. A colour this app does not know also takes the fallback.
import { CATEGORY_COLORS } from './categoryStyle.ts';
import { CATEGORY_TINTS, categoryIconName, categoryTintIndex, type IconName } from './icons.ts';
import type { ColorScheme } from './tokens.ts';

export interface CategoryColorStyle {
  /** Badge background. */
  bg: string;
  /** Icon and accent colour on the badge: at least 3:1 on `bg`. */
  fg: string;
  /** Chart and legend colour: at least 3:1 on the surface. */
  chart: string;
}

type S11Color = (typeof CATEGORY_COLORS)[number]['value'];

/** One designed rendering per S11 colour and theme, in CATEGORY_COLORS order. */
const S11_STYLES: Record<ColorScheme, Record<S11Color, CategoryColorStyle>> = {
  light: {
    '#C62828': { bg: '#FDECEC', fg: '#C62828', chart: '#C62828' },
    '#E65100': { bg: '#FDEEE3', fg: '#B44000', chart: '#C24600' },
    '#F9A825': { bg: '#FEF5DA', fg: '#8A6100', chart: '#A07000' },
    '#2E7D32': { bg: '#E6F3E7', fg: '#2E7D32', chart: '#2E7D32' },
    '#00796B': { bg: '#E0F2F0', fg: '#00796B', chart: '#00796B' },
    '#1565C0': { bg: '#E3EEFB', fg: '#1565C0', chart: '#1565C0' },
    '#6A1B9A': { bg: '#F1E6F6', fg: '#6A1B9A', chart: '#6A1B9A' },
    '#AD1457': { bg: '#FBE6EE', fg: '#AD1457', chart: '#AD1457' },
    '#5D4037': { bg: '#EFEAE8', fg: '#5D4037', chart: '#5D4037' },
    '#546E7A': { bg: '#ECEFF1', fg: '#546E7A', chart: '#546E7A' },
  },
  dark: {
    '#C62828': { bg: '#3D1C20', fg: '#FF8A80', chart: '#FF7A70' },
    '#E65100': { bg: '#3F2614', fg: '#FFAB70', chart: '#FF9A4D' },
    '#F9A825': { bg: '#3B3115', fg: '#FFD54F', chart: '#FBC02D' },
    '#2E7D32': { bg: '#163522', fg: '#81C784', chart: '#66BB6A' },
    '#00796B': { bg: '#0F3532', fg: '#4DD0C2', chart: '#26A69A' },
    '#1565C0': { bg: '#172B4D', fg: '#90CAF9', chart: '#64B5F6' },
    '#6A1B9A': { bg: '#2D1F45', fg: '#CE93D8', chart: '#BA68C8' },
    '#AD1457': { bg: '#3D1A2B', fg: '#F48FB1', chart: '#F06292' },
    '#5D4037': { bg: '#33281F', fg: '#D7B49E', chart: '#BCAAA4' },
    '#546E7A': { bg: '#263240', fg: '#B0BEC5', chart: '#90A4AE' },
  },
};

/** Chart colours for the icon tints, matching CATEGORY_TINTS order (the icons' own colour). */
const TINT_CHART: Record<ColorScheme, readonly string[]> = {
  light: ['#8A6512', '#1D4ED8', '#6D28D9', '#0E7A4C', '#B4234E', '#0F6E6E', '#B4470E', '#3F4B5F'],
  dark: ['#F0CB6E', '#8FB4FF', '#C4B1FF', '#6FDBA8', '#FF9DBA', '#6ED9D6', '#FFB078', '#B9C4D4'],
};

/**
 * A stable key for a category's look: `c0` to `c9` for an S11 colour, `t0` to `t7` for an icon
 * tint. Web maps keys to CSS classes; Android looks them up directly.
 */
export type CategoryStyleKey = `c${number}` | `t${number}`;

function colorIndex(color: string | null | undefined): number {
  if (!color) return -1;
  return CATEGORY_COLORS.findIndex((c) => c.value === color.toUpperCase());
}

export interface CategoryLook {
  icon: IconName;
  key: CategoryStyleKey;
}

/**
 * The icon and colour key of a category: its own S11 colour, else its main category's, else
 * the tint of its icon. `parentColor` is the main category's stored colour (null for a main
 * category). Reads stored values only.
 */
export function categoryLook(category: {
  icon: string | null;
  color: string | null;
  parentColor?: string | null;
}): CategoryLook {
  const icon = categoryIconName(category.icon);
  const own = colorIndex(category.color);
  if (own >= 0) return { icon, key: `c${own}` };
  const parent = colorIndex(category.parentColor ?? null);
  if (parent >= 0) return { icon, key: `c${parent}` };
  return { icon, key: `t${categoryTintIndex(icon)}` };
}

/** Colours for a key in a theme; an unknown key falls back to the neutral tint. */
export function categoryColorStyle(key: CategoryStyleKey, scheme: ColorScheme): CategoryColorStyle {
  const index = Number(key.slice(1));
  if (key.startsWith('c')) {
    const value = CATEGORY_COLORS[index]?.value;
    if (value) return S11_STYLES[scheme][value];
  }
  const tints = CATEGORY_TINTS[scheme];
  const i = key.startsWith('t') && tints[index] ? index : tints.length - 1;
  const tint = tints[i]!;
  return { bg: tint.bg, fg: tint.fg, chart: TINT_CHART[scheme][i]! };
}

/** Every key, for generating CSS classes. */
export const CATEGORY_STYLE_KEYS: readonly CategoryStyleKey[] = [
  ...CATEGORY_COLORS.map((_, i) => `c${i}` as CategoryStyleKey),
  ...CATEGORY_TINTS.light.map((_, i) => `t${i}` as CategoryStyleKey),
];
