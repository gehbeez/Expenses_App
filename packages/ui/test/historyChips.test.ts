import { EMPTY_HISTORY_FILTER, type HistoryFilter } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import { historyChips } from '../src/historyChips.ts';

const names = {
  wallet: (id: string) => (id === 'w1' ? 'Cash' : null),
  category: (id: string) => (id === 'c1' ? 'Transport › Parking' : null),
  person: () => null,
};

describe('historyChips (Phase 2E)', () => {
  it('EP-040, EP-041: For people, Not attributed and cards, each removed on its own', () => {
    const filter: HistoryFilter = {
      ...EMPTY_HISTORY_FILTER,
      forPersonIds: ['p1'],
      forNotAttributed: true,
      cardIds: ['k1'],
    };
    const chips = historyChips(
      filter,
      { ...names, person: (id) => (id === 'p1' ? 'Ali' : null), card: () => 'Mada ··1234' },
      'en',
    );
    expect(chips.map((c) => c.label)).toEqual(['For: Ali', 'For: Not attributed', 'Mada ··1234']);
    expect(chips[1]?.remove(filter)).toEqual({ ...filter, forNotAttributed: false });
    expect(chips[2]?.remove(filter)).toEqual({ ...filter, cardIds: [] });
  });

  it('EP-041: an S07 cycle link shows Money in or Money out after its wallet, removable', () => {
    const filter: HistoryFilter = {
      ...EMPTY_HISTORY_FILTER,
      walletIds: ['w1'],
      types: ['transfer', 'income'],
      walletCash: 'in',
    };
    const labels = historyChips(filter, names, 'en').map((c) => c.label);
    expect(labels.slice(-2)).toEqual(['Cash', 'Money in']);
    const chip = historyChips(filter, names, 'ar').find((c) => c.key === 'cash');
    expect(chip?.label).toBe('أموال واردة');
    expect(chip?.remove(filter)).toEqual({ ...filter, walletCash: null });
    expect(
      historyChips({ ...filter, walletCash: 'out' }, names, 'en').find((c) => c.key === 'cash')
        ?.label,
    ).toBe('Money out');
  });

  it('lists no chip for an empty filter', () => {
    expect(historyChips(EMPTY_HISTORY_FILTER, names, 'en')).toEqual([]);
  });

  it('lists each active filter, and removing a chip removes only it', () => {
    const filter: HistoryFilter = {
      ...EMPTY_HISTORY_FILTER,
      text: 'shop',
      from: '2026-11-01',
      minAmount: '5',
      maxAmount: '20',
      types: ['expense', 'refund'],
      walletIds: ['w1'],
      categoryIds: ['c1'],
      priorities: ['none'],
    };
    const chips = historyChips(filter, names, 'en');
    expect(chips.map((c) => c.label)).toEqual([
      'Search: shop',
      'From Nov 1, 2026',
      'Amount 5 to 20',
      'Expense',
      'Refund',
      'Cash',
      'Transport › Parking',
      'No priority',
    ]);
    const refund = chips.find((c) => c.key === 'type-refund');
    expect(refund?.remove(filter)).toEqual({ ...filter, types: ['expense'] });
    const dates = chips.find((c) => c.key === 'dates');
    expect(dates?.remove(filter)).toEqual({ ...filter, from: null, to: null });
  });

  it('lists tag and event chips (EP-039), each removing only itself', () => {
    const filter: HistoryFilter = {
      ...EMPTY_HISTORY_FILTER,
      tagIds: ['t1', 't2'],
      eventIds: ['e1'],
      priorities: ['essential'],
    };
    const withNames = {
      ...names,
      tag: (id: string) => (id === 't1' ? 'Travel' : null),
      event: (id: string) => (id === 'e1' ? 'Umrah 2026' : null),
    };
    const chips = historyChips(filter, withNames, 'en');
    expect(chips.map((c) => c.label)).toEqual([
      'Travel',
      'From a newer version',
      'Umrah 2026',
      'Essential',
    ]);
    expect(chips.find((c) => c.key === 'tag-t1')?.remove(filter)).toEqual({
      ...filter,
      tagIds: ['t2'],
    });
    expect(chips.find((c) => c.key === 'event-e1')?.remove(filter)).toEqual({
      ...filter,
      eventIds: [],
      forPersonIds: [],
      forNotAttributed: false,
      cardIds: [],
      walletCash: null,
      debtRelated: false,
    });
    // Callers that pass no tag or event names still get chips, never a crash.
    expect(historyChips(filter, names, 'en')[0]?.label).toBe('From a newer version');
  });

  it('is written in Arabic', () => {
    const chips = historyChips({ ...EMPTY_HISTORY_FILTER, maxAmount: '9' }, names, 'ar');
    expect(chips[0]?.label).toBe('المبلغ 9 على الأكثر');
  });
});
