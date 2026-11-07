// Design tokens (ADR-012): an original design system with light and dark themes. Colours
// are semantic; text pairs meet WCAG 2.2 AA, checked in test/tokens.test.ts.

export type ColorScheme = 'light' | 'dark';

export interface ColorTokens {
  background: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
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
}

export const COLORS: Record<ColorScheme, ColorTokens> = {
  light: {
    background: '#F6F7F9',
    surface: '#FFFFFF',
    surfaceAlt: '#ECEFF3',
    text: '#151A21',
    textMuted: '#4A5361',
    border: '#C8CFD9',
    primary: '#0E6A62',
    onPrimary: '#FFFFFF',
    income: '#1A6B39',
    expense: '#B3261E',
    warning: '#875200',
    focus: '#1D4ED8',
    link: '#1A56C4',
    disabled: '#757E8A',
  },
  dark: {
    background: '#0E1116',
    surface: '#171B22',
    surfaceAlt: '#21262F',
    text: '#E8EBF0',
    textMuted: '#A9B2BF',
    border: '#3A424F',
    primary: '#5FC9BC',
    onPrimary: '#062B27',
    income: '#6FD293',
    expense: '#FF8F86',
    warning: '#F2BA4E',
    focus: '#8DB6FF',
    link: '#8DB6FF',
    disabled: '#7D8794',
  },
};

/** Spacing scale in density-independent pixels (dp on mobile, CSS px on web). */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const RADIUS = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

/** Font sizes and line heights; system fonts only in R1 (ADR-012). Scaled by the OS. */
export const TYPE = {
  caption: { size: 12, lineHeight: 16 },
  body: { size: 15, lineHeight: 22 },
  label: { size: 14, lineHeight: 20 },
  title: { size: 20, lineHeight: 28 },
  amount: { size: 24, lineHeight: 32 },
} as const;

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
  ...(['text', 'textMuted', 'primary', 'income', 'expense', 'warning', 'link'] as const).flatMap(
    (fg) => (['background', 'surface', 'surfaceAlt'] as const).map((bg) => ({ fg, bg, min: 4.5 })),
  ),
  { fg: 'onPrimary', bg: 'primary', min: 4.5 },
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
