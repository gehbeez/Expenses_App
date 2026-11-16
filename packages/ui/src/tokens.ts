// Design tokens: Premium Fintech (ADR-040, proposed; docs/design/PREMIUM_FINTECH_DESIGN_SYSTEM.md).
// Navy and restrained gold on warm white (light) and deep navy (dark). Colours are semantic;
// text pairs meet WCAG 2.2 AA, checked in test/tokens.test.ts. The spec's base palette is
// adjusted where a value failed AA as text (income, expense, warning, secondary text).

export type ColorScheme = 'light' | 'dark';

export interface ColorTokens {
  background: string;
  surface: string;
  /** Elevated surface: unselected controls, input fills, nested panels. */
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  /** Brand colour for text, outlines and focus-level emphasis: navy (light), gold (dark). */
  primary: string;
  onPrimary: string;
  income: string;
  expense: string;
  warning: string;
  focus: string;
  /** Inline and standalone links (EP-070). */
  link: string;
  /** Text and borders of disabled controls; at least 3:1, though WCAG exempts them (EP-070). */
  disabled: string;
  /** Gold fill for primary actions, the Add button and selected navigation (spec 3.2). */
  accent: string;
  /** Text and icons on `accent`. */
  onAccent: string;
  /** Gold that is readable as text on every surface (gold itself is not, in light). */
  accentText: string;
  /** Soft gold tint behind selected navigation items and chips. */
  accentSoft: string;
  /** The premium balance card: navy in both themes. */
  hero: string;
  onHero: string;
  onHeroMuted: string;
  /** Gold on the hero card. */
  heroAccent: string;
  /** Tints behind income, expense and warning badges; text on them uses text tokens. */
  incomeSoft: string;
  expenseSoft: string;
  warningSoft: string;
  /** Shadow colour for raised cards (used with low opacity). */
  shadow: string;
}

export const COLORS: Record<ColorScheme, ColorTokens> = {
  light: {
    background: '#FAF9F6',
    surface: '#FFFFFF',
    surfaceAlt: '#F2F4F7',
    text: '#101828',
    textMuted: '#596275',
    border: '#D0D5DD',
    primary: '#0B1730',
    onPrimary: '#FFFFFF',
    income: '#0E7A4C',
    expense: '#C42020',
    warning: '#9A5800',
    focus: '#0B1730',
    link: '#7D5F0E',
    disabled: '#7E8796',
    accent: '#D4AF37',
    onAccent: '#0B1730',
    accentText: '#7D5F0E',
    accentSoft: '#F7EFD6',
    hero: '#0B1730',
    onHero: '#F8FAFC',
    onHeroMuted: '#C2CBDA',
    heroAccent: '#E5BD60',
    incomeSoft: '#E6F4EC',
    expenseSoft: '#FCE9E9',
    warningSoft: '#FDF1DC',
    shadow: '#0B1730',
  },
  dark: {
    background: '#071221',
    surface: '#101F33',
    surfaceAlt: '#182A40',
    text: '#F8FAFC',
    textMuted: '#A8B4C5',
    border: '#3A4D66',
    primary: '#D4AF37',
    onPrimary: '#071221',
    income: '#35C98A',
    expense: '#FF7676',
    warning: '#FBBF24',
    focus: '#E5BD60',
    link: '#E5BD60',
    disabled: '#7C8BA0',
    accent: '#D4AF37',
    onAccent: '#071221',
    accentText: '#E5BD60',
    accentSoft: '#2B2A22',
    hero: '#14263D',
    onHero: '#F8FAFC',
    onHeroMuted: '#B3BFD0',
    heroAccent: '#E5BD60',
    incomeSoft: '#12352A',
    expenseSoft: '#3A1D24',
    warningSoft: '#3A2E12',
    shadow: '#000000',
  },
};

/** Spacing scale in density-independent pixels (dp on mobile, CSS px on web). */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Radii (spec 3.4): inputs 12, buttons 12, cards 16 to 20. */
export const RADIUS = { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 } as const;

/** Font sizes and line heights (spec 3.3), in Readex Pro (ADR-040). Scaled by the OS. */
export const TYPE = {
  caption: { size: 12, lineHeight: 16 },
  body: { size: 15, lineHeight: 22 },
  label: { size: 14, lineHeight: 20 },
  cardTitle: { size: 16, lineHeight: 22 },
  section: { size: 18, lineHeight: 26 },
  title: { size: 24, lineHeight: 32 },
  amount: { size: 24, lineHeight: 32 },
  hero: { size: 36, lineHeight: 44 },
} as const;

/** One family for Arabic and Latin (ADR-040). Web loads it with @fontsource/readex-pro. */
export const FONT_FAMILY = 'Readex Pro';

export type FontWeight = '400' | '500' | '600' | '700';

/**
 * Android cannot pick a weight from one family name, so each weight is its own family, as
 * @expo-google-fonts/readex-pro registers them. Web uses FONT_FAMILY with font-weight.
 */
export const NATIVE_FONT_FAMILIES: Record<FontWeight, string> = {
  '400': 'ReadexPro_400Regular',
  '500': 'ReadexPro_500Medium',
  '600': 'ReadexPro_600SemiBold',
  '700': 'ReadexPro_700Bold',
};

/** Raised cards: one subtle shadow level (spec 3.4), shadow token at this opacity. */
export const ELEVATION = { cardOpacity: 0.06, cardBlur: 16, cardOffsetY: 4 } as const;

/** Minimum touch target: 48 dp covers Android (48) and iOS (44); also WCAG 2.5.8. */
export const MIN_TOUCH_TARGET = 48;

/** Web layout switches from the bottom bar to the sidebar at this width (blueprint §18). */
export const WIDE_LAYOUT_MIN_WIDTH = 1024;

/** Text and non-text pairs that must stay readable, with their WCAG minimum ratio. */
export const CONTRAST_PAIRS: readonly {
  fg: keyof ColorTokens;
  bg: keyof ColorTokens;
  min: number;
}[] = [
  ...(
    ['text', 'textMuted', 'primary', 'income', 'expense', 'warning', 'link', 'accentText'] as const
  ).flatMap((fg) =>
    (['background', 'surface', 'surfaceAlt'] as const).map((bg) => ({ fg, bg, min: 4.5 })),
  ),
  { fg: 'onPrimary', bg: 'primary', min: 4.5 },
  { fg: 'onAccent', bg: 'accent', min: 4.5 },
  { fg: 'onHero', bg: 'hero', min: 4.5 },
  { fg: 'onHeroMuted', bg: 'hero', min: 4.5 },
  { fg: 'heroAccent', bg: 'hero', min: 4.5 },
  { fg: 'text', bg: 'accentSoft', min: 4.5 },
  { fg: 'accentText', bg: 'accentSoft', min: 4.5 },
  ...(['incomeSoft', 'expenseSoft', 'warningSoft'] as const).map((bg) => ({
    fg: 'text' as const,
    bg,
    min: 4.5,
  })),
  { fg: 'income', bg: 'incomeSoft', min: 4.5 },
  { fg: 'expense', bg: 'expenseSoft', min: 4.5 },
  { fg: 'warning', bg: 'warningSoft', min: 4.5 },
  ...(['background', 'surface'] as const).map((bg) => ({ fg: 'focus' as const, bg, min: 3 })),
  ...(['background', 'surface', 'surfaceAlt'] as const).map((bg) => ({
    fg: 'disabled' as const,
    bg,
    min: 3,
  })),
];

/**
 * Category swatches keep their stored colours (EP-070, D1), so some are under 3:1 on a
 * surface. Every swatch gets a 1 px outline in this token, which carries the 3:1 non-text
 * contrast; the colour's name is always in the label, so colour is never the only cue.
 */
export const CATEGORY_SWATCH_OUTLINE: keyof ColorTokens = 'text';

function channel(hex: string, offset: number): number {
  const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

/** WCAG 2.x contrast ratio of two `#RRGGBB` colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Chart series colours (spec 3.2: gold leads key highlights). Each is at least 3:1 against
 * the surface it is drawn on, and charts always carry text values beside them, so colour is
 * never the only cue. The last colour is for "Other".
 */
export const CHART_COLORS: Record<ColorScheme, readonly string[]> = {
  light: ['#B08A1C', '#1E3A8A', '#3B82F6', '#7C3AED', '#0E7A4C', '#C2410C', '#7E8796'],
  dark: ['#E5BD60', '#7FA6FF', '#4FB3F6', '#B69CFF', '#35C98A', '#FF9F5A', '#8C99AD'],
};
