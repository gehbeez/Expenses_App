// CSS custom properties generated from the ui tokens (ADR-012). The dark theme follows the
// device setting through prefers-color-scheme, so no script is needed to pick it.
import {
  CATEGORY_STYLE_KEYS,
  CHART_COLORS,
  categoryColorStyle,
  COLORS,
  ELEVATION,
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  WIDE_LAYOUT_MIN_WIDTH,
  type ColorTokens,
} from '@expense-planner/ui';

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

function hexToRgb(hex: string): string {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
}

function colorVars(colors: ColorTokens, cardShadowOpacity: number): string {
  const shadow = `0 ${ELEVATION.cardOffsetY}px ${ELEVATION.cardBlur}px rgb(${hexToRgb(colors.shadow)} / ${cardShadowOpacity})`;
  return (
    (Object.keys(colors) as (keyof ColorTokens)[])
      .map((name) => `--color-${kebab(name)}:${colors[name]};`)
      .join('') + `--shadow-card:${shadow};`
  );
}

/**
 * Category colours (ADR-040, point 5: S11 colours and icon-tint fallbacks) and chart series,
 * designed per theme (packages/ui categoryAppearance.ts, tokens.ts).
 */
function paletteVars(scheme: 'light' | 'dark'): string {
  const tints = CATEGORY_STYLE_KEYS.map((key) => {
    const c = categoryColorStyle(key, scheme);
    return `--cat-${key}-bg:${c.bg};--cat-${key}-fg:${c.fg};--cat-${key}-chart:${c.chart};`;
  }).join('');
  const series = CHART_COLORS[scheme].map((c, i) => `--series-${i}:${c};`).join('');
  return tints + series;
}

// Dark surfaces need a deeper shadow to read as raised at all.
const LIGHT_VARS = colorVars(COLORS.light, ELEVATION.cardOpacity) + paletteVars('light');
const DARK_VARS = colorVars(COLORS.dark, 0.3) + paletteVars('dark');

const TINT_RULES = CATEGORY_STYLE_KEYS.map(
  (key) =>
    `.cat-${key}{background:var(--cat-${key}-bg);color:var(--cat-${key}-fg);}` +
    `.donut-slice.cat-${key}{stroke:var(--cat-${key}-chart);background:none;}` +
    `.legend-dot.cat-${key}{background:var(--cat-${key}-chart);}`,
).join('');
const SERIES_RULES = CHART_COLORS.light
  .map(
    (_, i) =>
      `.donut-slice.series-${i}{stroke:var(--series-${i});}.legend-dot.series-${i}{background:var(--series-${i});}`,
  )
  .join('');

function scaleVars(prefix: string, scale: Readonly<Record<string, number>>): string {
  return Object.entries(scale)
    .map(([name, px]) => `--${prefix}-${name}:${px}px;`)
    .join('');
}

const typeVars = Object.entries(TYPE)
  .map(
    ([name, t]) =>
      `--type-${name}-size:${t.size / 16}rem;--type-${name}-line:${t.lineHeight / t.size};`,
  )
  .join('');

// The device setting applies unless S16 chose Light or Dark (EP-024): the preload script sets
// data-theme on <html> before first paint, so a manual choice never flashes the other theme.
export const THEME_CSS =
  `:root{color-scheme:light dark;${LIGHT_VARS}${scaleVars('space', SPACE)}` +
  `${scaleVars('radius', RADIUS)}${typeVars}--touch-target:${MIN_TOUCH_TARGET}px;}` +
  `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${DARK_VARS}}}` +
  `:root[data-theme="light"]{color-scheme:light;}` +
  `:root[data-theme="dark"]{color-scheme:dark;${DARK_VARS}}` +
  TINT_RULES +
  SERIES_RULES;

/** Media query for the wide layout (sidebar); CSS repeats the value in globals.css. */
export const WIDE_LAYOUT_QUERY = `(min-width: ${WIDE_LAYOUT_MIN_WIDTH}px)`;
