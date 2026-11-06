import type { MessageKey } from './messages/index.ts';

/**
 * S11 icon and color choices (ADR-017, blueprint S11). Icons are emoji, as R1 uses system
 * fonts only; every choice has a spoken name, and the category name is always shown, so
 * colour is never the only cue (ADR-012).
 */
export const CATEGORY_ICONS = [
  { value: '🛒', labelKey: 'icon.cart' },
  { value: '🍽️', labelKey: 'icon.food' },
  { value: '☕', labelKey: 'icon.coffee' },
  { value: '🚗', labelKey: 'icon.car' },
  { value: '🏠', labelKey: 'icon.home' },
  { value: '🩺', labelKey: 'icon.health' },
  { value: '🎓', labelKey: 'icon.education' },
  { value: '🎁', labelKey: 'icon.gift' },
  { value: '✈️', labelKey: 'icon.travel' },
  { value: '📱', labelKey: 'icon.phone' },
  { value: '🧾', labelKey: 'icon.bill' },
  { value: '💰', labelKey: 'icon.money' },
  { value: '💼', labelKey: 'icon.work' },
  { value: '👪', labelKey: 'icon.family' },
  { value: '🎬', labelKey: 'icon.fun' },
  { value: '🐾', labelKey: 'icon.pet' },
] as const satisfies readonly { value: string; labelKey: MessageKey }[];

export const CATEGORY_COLORS = [
  { value: '#C62828', labelKey: 'color.red' },
  { value: '#E65100', labelKey: 'color.orange' },
  { value: '#F9A825', labelKey: 'color.yellow' },
  { value: '#2E7D32', labelKey: 'color.green' },
  { value: '#00796B', labelKey: 'color.teal' },
  { value: '#1565C0', labelKey: 'color.blue' },
  { value: '#6A1B9A', labelKey: 'color.purple' },
  { value: '#AD1457', labelKey: 'color.pink' },
  { value: '#5D4037', labelKey: 'color.brown' },
  { value: '#546E7A', labelKey: 'color.gray' },
] as const satisfies readonly { value: string; labelKey: MessageKey }[];

/** Spoken name of a stored icon or color value, or null for a value not in the lists. */
export function categoryStyleLabel(value: string | null): MessageKey | null {
  if (value === null) return null;
  return (
    [...CATEGORY_ICONS, ...CATEGORY_COLORS].find((choice) => choice.value === value)?.labelKey ??
    null
  );
}

/**
 * The icon to show for a category: one of CATEGORY_ICONS, else nothing. Built-in categories
 * store an icon *name* (EP-007, for a later icon set), which is never shown as text.
 */
export function categoryIconOf(icon: string | null): string | null {
  return CATEGORY_ICONS.some((choice) => choice.value === icon) ? icon : null;
}

/** S11 tree marks. They are not mirrored by text direction, so each direction has its own. */
export function categoryTreeMarks(language: 'en' | 'ar'): {
  closed: string;
  open: string;
  branch: string;
} {
  return language === 'ar'
    ? { closed: '◂', open: '▾', branch: '↲' }
    : { closed: '▸', open: '▾', branch: '↳' };
}
