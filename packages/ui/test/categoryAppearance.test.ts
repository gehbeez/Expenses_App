import { describe, expect, it } from 'vitest';
import {
  CATEGORY_COLORS,
  CATEGORY_STYLE_KEYS,
  COLORS,
  categoryColorStyle,
  categoryLook,
  contrastRatio,
} from '../src/index.ts';

describe('categoryLook (ADR-040, point 5)', () => {
  it('uses the category’s own S11 colour', () => {
    expect(categoryLook({ icon: 'basket', color: '#1565C0' }).key).toBe('c5');
  });

  it('falls back to the main category’s colour', () => {
    expect(categoryLook({ icon: 'fuel', color: null, parentColor: '#2E7D32' }).key).toBe('c3');
  });

  it('falls back to the icon tint without colours', () => {
    expect(categoryLook({ icon: 'basket', color: null, parentColor: null }).key).toBe('t0');
  });

  it('treats an unknown colour value as no colour', () => {
    expect(categoryLook({ icon: 'basket', color: '#123456' }).key).toBe('t0');
    expect(categoryLook({ icon: null, color: 'teal' }).key).toBe('t7');
  });

  it('reads lower-case stored values as the same colour', () => {
    expect(categoryLook({ icon: null, color: '#c62828' }).key).toBe('c0');
  });
});

describe('category colour contrast, both themes', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const key of CATEGORY_STYLE_KEYS) {
      it(`${scheme} ${key}: icon 3:1 on badge, chart 3:1 on surface and background`, () => {
        const s = categoryColorStyle(key, scheme);
        expect(contrastRatio(s.fg, s.bg)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(s.chart, COLORS[scheme].surface)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(s.chart, COLORS[scheme].background)).toBeGreaterThanOrEqual(3);
      });
    }
  }

  it('has a style for every S11 colour (stored values unchanged)', () => {
    expect(CATEGORY_STYLE_KEYS.filter((k) => k.startsWith('c'))).toHaveLength(
      CATEGORY_COLORS.length,
    );
  });
});
