// Built-in categories seeded for every new profile (product owner, 2026-11-03; DECISIONS.md).
// Labels are shown in the current language until the user renames a category.

export const DEFAULT_CATEGORIES = [
  { key: 'groceries', kind: 'expense', icon: 'basket', label: { en: 'Groceries', ar: 'البقالة' } },
  {
    key: 'dining',
    kind: 'expense',
    icon: 'restaurant',
    label: { en: 'Dining out', ar: 'المطاعم' },
  },
  { key: 'transport', kind: 'expense', icon: 'bus', label: { en: 'Transport', ar: 'المواصلات' } },
  { key: 'fuel', kind: 'expense', icon: 'fuel', label: { en: 'Fuel', ar: 'الوقود' } },
  {
    key: 'housing',
    kind: 'expense',
    icon: 'home',
    label: { en: 'Housing & rent', ar: 'السكن والإيجار' },
  },
  {
    key: 'utilities',
    kind: 'expense',
    icon: 'bolt',
    label: { en: 'Utilities', ar: 'الفواتير والخدمات' },
  },
  {
    key: 'phone',
    kind: 'expense',
    icon: 'phone',
    label: { en: 'Phone & internet', ar: 'الهاتف والإنترنت' },
  },
  { key: 'health', kind: 'expense', icon: 'heart', label: { en: 'Health', ar: 'الصحة' } },
  { key: 'education', kind: 'expense', icon: 'school', label: { en: 'Education', ar: 'التعليم' } },
  { key: 'shopping', kind: 'expense', icon: 'bag', label: { en: 'Shopping', ar: 'التسوق' } },
  {
    key: 'entertainment',
    kind: 'expense',
    icon: 'ticket',
    label: { en: 'Entertainment', ar: 'الترفيه' },
  },
  { key: 'travel', kind: 'expense', icon: 'plane', label: { en: 'Travel', ar: 'السفر' } },
  {
    key: 'family',
    kind: 'expense',
    icon: 'people',
    label: { en: 'Family & children', ar: 'الأسرة والأطفال' },
  },
  {
    key: 'gifts_given',
    kind: 'expense',
    icon: 'gift',
    label: { en: 'Gifts & donations', ar: 'الهدايا والتبرعات' },
  },
  {
    key: 'fees',
    kind: 'expense',
    icon: 'receipt',
    label: { en: 'Fees & charges', ar: 'الرسوم والعمولات' },
  },
  {
    key: 'other_expense',
    kind: 'expense',
    icon: 'dots',
    label: { en: 'Other expenses', ar: 'مصروفات أخرى' },
  },
  { key: 'salary', kind: 'income', icon: 'briefcase', label: { en: 'Salary', ar: 'الراتب' } },
  { key: 'business', kind: 'income', icon: 'store', label: { en: 'Business', ar: 'الأعمال' } },
  {
    key: 'investments',
    kind: 'income',
    icon: 'chart',
    label: { en: 'Investments', ar: 'الاستثمارات' },
  },
  {
    key: 'gifts_received',
    kind: 'income',
    icon: 'gift',
    label: { en: 'Gifts received', ar: 'هدايا مستلمة' },
  },
  {
    key: 'other_income',
    kind: 'income',
    icon: 'dots',
    label: { en: 'Other income', ar: 'دخل آخر' },
  },
] as const;

/** ADR-036: subcategories seeded under existing main categories, for new profiles only. */
export const STARTER_SUBCATEGORIES = [
  {
    key: 'dining_restaurants',
    parent: 'dining',
    label: { en: 'Restaurants', ar: 'مطاعم ووجبات' },
  },
  { key: 'dining_coffee', parent: 'dining', label: { en: 'Coffee', ar: 'القهوة' } },
  { key: 'transport_parking', parent: 'transport', label: { en: 'Parking', ar: 'مواقف السيارات' } },
  {
    key: 'transport_car_maintenance',
    parent: 'transport',
    label: { en: 'Car maintenance', ar: 'صيانة السيارة' },
  },
  {
    key: 'utilities_electricity',
    parent: 'utilities',
    label: { en: 'Electricity', ar: 'الكهرباء' },
  },
  { key: 'utilities_water', parent: 'utilities', label: { en: 'Water', ar: 'المياه' } },
  { key: 'housing_rent', parent: 'housing', label: { en: 'Rent', ar: 'الإيجار' } },
  {
    key: 'housing_maintenance',
    parent: 'housing',
    label: { en: 'Home maintenance', ar: 'صيانة المنزل' },
  },
] as const;

export type DefaultCategory = (typeof DEFAULT_CATEGORIES)[number];
export type StarterSubcategory = (typeof STARTER_SUBCATEGORIES)[number];
export type DefaultCategoryKey = DefaultCategory['key'] | StarterSubcategory['key'];

export const DEFAULT_CATEGORY_KEYS = [
  ...DEFAULT_CATEGORIES.map((c) => c.key),
  ...STARTER_SUBCATEGORIES.map((c) => c.key),
] as [DefaultCategoryKey, ...DefaultCategoryKey[]];

/** ADR-003: transfer fees are expenses in this category. */
export const FEES_CATEGORY_KEY = 'fees' satisfies DefaultCategoryKey;

/** Label of a built-in category in the given language. */
export function defaultCategoryLabel(key: DefaultCategoryKey, locale: 'en' | 'ar'): string {
  const category = [...DEFAULT_CATEGORIES, ...STARTER_SUBCATEGORIES].find((c) => c.key === key);
  return category ? category.label[locale] : key;
}
