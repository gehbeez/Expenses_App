import { describe, expect, it } from 'vitest';
import { MESSAGES, MORE_ITEMS, SCREEN_IDS, SCREENS, TABS } from '../src/index.ts';

describe('navigation model (blueprint §5, §19)', () => {
  it('has the bottom bar order Home, Budget, Add, Wallets, More with Add central', () => {
    expect(TABS.map((t) => t.id)).toEqual(['home', 'budget', 'add', 'wallets', 'more']);
    expect(TABS.filter((t) => t.primary).map((t) => t.id)).toEqual(['add']);
    expect(TABS[Math.floor(TABS.length / 2)]?.id).toBe('add');
  });

  it('maps tabs to their screen IDs', () => {
    expect(Object.fromEntries(TABS.map((t) => [t.id, t.screen]))).toEqual({
      home: 'S02',
      budget: 'S08',
      add: 'S04',
      wallets: 'S06',
      more: null,
    });
  });

  it('describes all 20 screens with a title and a backlog item', () => {
    expect(SCREEN_IDS).toHaveLength(20);
    for (const id of SCREEN_IDS) {
      expect(MESSAGES.en[SCREENS[id].titleKey], id).toBeTruthy();
      expect(SCREENS[id].backlogItem, id).toMatch(/^EP-\d{3}$/);
    }
    expect(SCREEN_IDS.filter((id) => SCREENS[id].release === 'Later')).toEqual([
      'S14',
      'S15',
      'S18',
      'S20',
    ]);
  });

  it('has unique paths', () => {
    const paths = [...TABS.map((t) => t.path), ...MORE_ITEMS.map((m) => m.path)];
    expect(new Set(paths).size).toBe(paths.length);
    for (const item of MORE_ITEMS) expect(item.path.startsWith('/more/')).toBe(true);
  });

  it('labels every tab in both languages', () => {
    for (const tab of TABS) {
      for (const catalog of Object.values(MESSAGES)) {
        expect(catalog[tab.labelKey]).toBeTruthy();
        expect(catalog[tab.a11yLabelKey]).toBeTruthy();
      }
    }
  });
});
