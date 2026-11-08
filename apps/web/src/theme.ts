// CSS custom properties generated from the ui tokens (ADR-012). The dark theme follows the
// device setting through prefers-color-scheme, so no script is needed to pick it.
import {
  COLORS,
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

function colorVars(colors: ColorTokens): string {
  return (Object.keys(colors) as (keyof ColorTokens)[])
    .map((name) => `--color-${kebab(name)}:${colors[name]};`)
    .join('');
}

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
  `:root{color-scheme:light dark;${colorVars(COLORS.light)}${scaleVars('space', SPACE)}` +
  `${scaleVars('radius', RADIUS)}${typeVars}--touch-target:${MIN_TOUCH_TARGET}px;}` +
  `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${colorVars(COLORS.dark)}}}` +
  `:root[data-theme="light"]{color-scheme:light;}` +
  `:root[data-theme="dark"]{color-scheme:dark;${colorVars(COLORS.dark)}}`;

/** Media query for the wide layout (sidebar); CSS repeats the value in globals.css. */
export const WIDE_LAYOUT_QUERY = `(min-width: ${WIDE_LAYOUT_MIN_WIDTH}px)`;
