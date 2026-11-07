import { describe, expect, it } from 'vitest';
import {
  CATEGORY_COLORS,
  CATEGORY_SWATCH_OUTLINE,
  COLORS,
  type ColorTokens,
  CONTRAST_PAIRS,
  contrastRatio,
  MIN_TOUCH_TARGET,
} from '../src/index.ts';

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
  });
});

describe('colour tokens (ADR-012: WCAG 2.2 AA in both themes)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const { fg, bg, min } of CONTRAST_PAIRS) {
      it(`${scheme}: ${fg} on ${bg} >= ${min}:1`, () => {
        expect(contrastRatio(COLORS[scheme][fg], COLORS[scheme][bg])).toBeGreaterThanOrEqual(min);
      });
    }
  }

  it('defines the same tokens as #RRGGBB in both themes', () => {
    expect(Object.keys(COLORS.dark).sort()).toEqual(Object.keys(COLORS.light).sort());
    for (const scheme of ['light', 'dark'] as const) {
      for (const token of Object.keys(COLORS[scheme]) as (keyof ColorTokens)[]) {
        expect(COLORS[scheme][token], token).toMatch(/^#[0-9A-F]{6}$/);
      }
    }
  });

  it('keeps income and expense distinguishable beyond hue alone', () => {
    // Colour is never the only cue (labels and signs carry meaning); still, the two must
    // differ clearly from each other.
    for (const scheme of ['light', 'dark'] as const) {
      expect(COLORS[scheme].income).not.toBe(COLORS[scheme].expense);
    }
  });

  it('outlines category swatches at 3:1 in both themes, keeping the stored colours (D1)', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const outline = COLORS[scheme][CATEGORY_SWATCH_OUTLINE];
      for (const bg of ['background', 'surface', 'surfaceAlt'] as const) {
        expect(
          contrastRatio(outline, COLORS[scheme][bg]),
          `${scheme} ${bg}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
    // The values are stored on categories; changing one would change users' data.
    expect(CATEGORY_COLORS.map((c) => c.value)).toEqual([
      '#C62828',
      '#E65100',
      '#F9A825',
      '#2E7D32',
      '#00796B',
      '#1565C0',
      '#6A1B9A',
      '#AD1457',
      '#5D4037',
      '#546E7A',
    ]);
  });

  it('uses a touch target of at least 48', () => {
    expect(MIN_TOUCH_TARGET).toBeGreaterThanOrEqual(48);
  });
});
