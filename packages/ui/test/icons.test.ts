import { describe, expect, it } from 'vitest';
import {
  CATEGORY_ICONS,
  CATEGORY_TINTS,
  CHART_COLORS,
  COLORS,
  categoryIconName,
  categoryTint,
  contrastRatio,
  ICON_NAMES,
  walletIconName,
} from '../src/index.ts';
import { DEFAULT_CATEGORIES } from '@expense-planner/contracts';

describe('icon names (EP-088)', () => {
  it('maps every built-in category icon to its own icon, not the fallback', () => {
    for (const c of DEFAULT_CATEGORIES) {
      const name = categoryIconName(c.icon);
      expect(ICON_NAMES).toContain(name);
      expect(name, c.key).not.toBe('folder');
    }
  });

  it('maps every S11 emoji choice to an icon', () => {
    for (const choice of CATEGORY_ICONS) {
      expect(categoryIconName(choice.value), choice.value).not.toBe('folder');
    }
  });

  it('falls back to a folder for empty or unknown values', () => {
    expect(categoryIconName(null)).toBe('folder');
    expect(categoryIconName('something-new')).toBe('folder');
  });

  it('names an icon for each wallet type', () => {
    expect(walletIconName('cash')).toBe('cash');
    expect(walletIconName('bank')).toBe('bank');
    expect(walletIconName('credit')).toBe('card');
    expect(walletIconName('other')).toBe('wallet');
  });
});

describe('category tints and chart colours (WCAG 1.4.11, 3:1 for graphics)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    it(`${scheme}: each badge icon is at least 3:1 on its tint`, () => {
      for (const t of CATEGORY_TINTS[scheme]) {
        expect(contrastRatio(t.fg, t.bg), `${t.fg} on ${t.bg}`).toBeGreaterThanOrEqual(3);
      }
    });

    it(`${scheme}: each chart colour is at least 3:1 on the surface`, () => {
      for (const c of CHART_COLORS[scheme]) {
        expect(contrastRatio(c, COLORS[scheme].surface), c).toBeGreaterThanOrEqual(3);
      }
    });

    it(`${scheme}: every icon gets a tint`, () => {
      expect(categoryTint('basket', scheme)).toBeDefined();
      expect(categoryTint('folder', scheme)).toBeDefined();
    });
  }
});
