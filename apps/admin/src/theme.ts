// The shared colour and spacing tokens as CSS custom properties (ADR-012, ADR-040), following
// the device's light or dark setting.
import { COLORS, MIN_TOUCH_TARGET, RADIUS, SPACE, type ColorTokens } from '@expense-planner/ui';

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function colorVars(colors: ColorTokens): string {
  return (Object.keys(colors) as (keyof ColorTokens)[])
    .map((name) => `--color-${kebab(name)}:${colors[name]};`)
    .join('');
}

const scale = (prefix: string, values: Readonly<Record<string, number>>) =>
  Object.entries(values)
    .map(([name, px]) => `--${prefix}-${name}:${px}px;`)
    .join('');

export const THEME_CSS =
  `:root{color-scheme:light dark;${colorVars(COLORS.light)}${scale('space', SPACE)}` +
  `${scale('radius', RADIUS)}--touch-target:${MIN_TOUCH_TARGET}px;}` +
  `@media (prefers-color-scheme: dark){:root{${colorVars(COLORS.dark)}}}`;
