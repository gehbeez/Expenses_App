import { describe, expect, it } from 'vitest';
import { MESSAGES, MORE_ITEMS, SCREEN_IDS, SCREENS, TABS, tabOfPath } from '../src/index.ts';

describe('navigation model (blueprint §5, §19)', () => {
  it('has the bottom bar order Home, Transactions, Add, Budgets, More with Add central (R4)', () => {
    expect(TABS.map((t) => t.id)).toEqual(['home', 'transactions', 'add', 'budget', 'more']);
    expect(TABS.filter((t) => t.primary).map((t) => t.id)).toEqual(['add']);
    expect(TABS[Math.floor(TABS.length / 2)]?.id).toBe('add');
  });

  it('maps tabs to their screen IDs', () => {
    expect(Object.fromEntries(TABS.map((t) => [t.id, t.screen]))).toEqual({
      home: 'S02',
      transactions: 'S03',
      add: 'S04',
      budget: 'S08',
      more: null,
    });
  });

  it('describes all 23 screens with a title and a backlog item', () => {
    expect(SCREEN_IDS).toHaveLength(23);
    for (const id of SCREEN_IDS) {
      expect(MESSAGES.en[SCREENS[id].titleKey], id).toBeTruthy();
      expect(SCREENS[id].backlogItem, id).toMatch(/^EP-\d{3}$/);
    }
    expect(SCREEN_IDS.filter((id) => SCREENS[id].release === 'Later')).toEqual(['S18']);
  });

  it('has unique paths', () => {
    const paths = [...TABS.map((t) => t.path), ...MORE_ITEMS.map((m) => m.path)];
    expect(new Set(paths).size).toBe(paths.length);
    // Wallets keep their own route (R4: reachable from More and Home); the rest sit under /more.
    for (const item of MORE_ITEMS.filter((m) => m.screen !== 'S06')) {
      expect(item.path.startsWith('/more/')).toBe(true);
    }
    expect(MORE_ITEMS[0]).toEqual({ screen: 'S06', path: '/wallets', icon: 'wallets' });
  });

  it('finds the tab of a path: the longest match, wallets under More', () => {
    expect(tabOfPath('/')).toBe('home');
    expect(tabOfPath('/more/transactions/')).toBe('transactions');
    expect(tabOfPath('/more/settings/')).toBe('more');
    expect(tabOfPath('/more/')).toBe('more');
    expect(tabOfPath('/wallets/detail/')).toBe('more');
    expect(tabOfPath('/budget/edit/')).toBe('budget');
    expect(tabOfPath('/add/')).toBe('add');
    expect(tabOfPath('/transaction/')).toBeNull();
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
