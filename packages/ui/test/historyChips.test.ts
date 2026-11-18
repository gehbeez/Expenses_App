import { EMPTY_HISTORY_FILTER, type HistoryFilter } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import { historyChips } from '../src/historyChips.ts';

const names = {
  wallet: (id: string) => (id === 'w1' ? 'Cash' : null),
  category: (id: string) => (id === 'c1' ? 'Transport › Parking' : null),
  person: () => null,
};

describe('historyChips (Phase 2E)', () => {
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

  it('is written in Arabic', () => {
    const chips = historyChips({ ...EMPTY_HISTORY_FILTER, maxAmount: '9' }, names, 'ar');
    expect(chips[0]?.label).toBe('المبلغ 9 على الأكثر');
  });
});
