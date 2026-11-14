import { describe, expect, it } from 'vitest';
import { conflictRecordLabel, conflictRows } from '../src/index.ts';

// EP-022 (D4, D10): a conflict's differences as rows, in English and Arabic.
const lookups = {
  walletName: (id: string) => (id === 'w1' ? 'Cash' : id === 'w2' ? 'Bank' : null),
  categoryName: (id: string) => (id === 'c1' ? 'Groceries' : null),
  timeZone: 'Asia/Riyadh',
};
const record = { currency: 'SAR', amountMinor: 100 };

describe('conflictRows', () => {
  it('formats amounts, wallets, categories, status and empty values, in a fixed order', () => {
    const rows = conflictRows(
      record,
      [
        { field: 'note', synced: null, mine: 'Lunch' },
        { field: 'walletId', synced: 'w1', mine: 'w2' },
        { field: 'amountMinor', synced: 100, mine: 150 },
        { field: 'status', synced: 'posted', mine: 'void' },
        { field: 'categoryId', synced: 'c1', mine: 'gone' },
        { field: 'occurredTz', synced: 'Asia/Riyadh', mine: 'UTC' },
        { field: 'somethingNew', synced: 1, mine: 2 },
      ],
      'en',
      lookups,
    );
    expect(rows.map((r) => r.field)).toEqual([
      'status',
      'amountMinor',
      'walletId',
      'categoryId',
      'note',
      'somethingNew',
    ]);
    expect(rows[0]).toMatchObject({ label: 'Status', synced: 'Active', mine: 'Deleted' });
    expect(rows[1]).toMatchObject({ label: 'Amount' });
    expect(rows[1]!.synced).toContain('1.00');
    expect(rows[1]!.mine).toContain('1.50');
    expect(rows[2]).toMatchObject({ synced: 'Cash', mine: 'Bank' });
    expect(rows[3]).toMatchObject({ synced: 'Groceries', mine: '—' });
    expect(rows[4]).toMatchObject({ synced: '—', mine: 'Lunch' });
    expect(rows[5]).toMatchObject({ label: 'Other details', synced: '1', mine: '2' });
  });

  it('reads in Arabic, and a priority of none is named', () => {
    const [row] = conflictRows(
      record,
      [{ field: 'priority', synced: null, mine: 'essential' }],
      'ar',
      lookups,
    );
    expect(row).toMatchObject({ label: 'الأولوية' });
    expect(row!.synced).not.toBe('—');
    expect(conflictRecordLabel('transfers', 'ar')).toBe('تحويل');
  });
});
