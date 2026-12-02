// EP-053 (Batch 8): the derived id, section order with unknown ids kept, and the newer-wins merge.
import { describe, expect, it } from 'vitest';
import {
  arrangeSections,
  dashboardPreferencesId,
  mergeFields,
  storedSections,
} from '../src/index.ts';

const OWNER = '01900000-0000-7000-8000-000000000001';
const KNOWN = ['a', 'b', 'c', 'd'] as const;

describe('dashboard preferences (EP-053)', () => {
  it('derives the same id on every device, and one per dashboard and form factor', () => {
    const phone = dashboardPreferencesId(OWNER, 'main', 'phone');
    expect(dashboardPreferencesId(OWNER, 'main', 'phone')).toBe(phone);
    expect(phone).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(dashboardPreferencesId(OWNER, 'main', 'desktop')).not.toBe(phone);
    expect(dashboardPreferencesId(OWNER, 'other', 'phone')).not.toBe(phone);
  });

  it('arranges by stored order, and places sections the record does not name by default', () => {
    expect(arrangeSections(KNOWN, [])).toEqual(KNOWN.map((id) => ({ id, visible: true })));
    const arranged = arrangeSections(KNOWN, [
      { id: 'c', visible: false, order: 0 },
      { id: 'zz', visible: true, order: 1 },
      { id: 'a', visible: true, order: 2 },
    ]);
    // b follows a (its default neighbour); d follows c; the unknown zz is not shown.
    expect(arranged).toEqual([
      { id: 'c', visible: false },
      { id: 'd', visible: true },
      { id: 'a', visible: true },
      { id: 'b', visible: true },
    ]);
  });

  it('keeps unknown sections with their order when storing', () => {
    const previous = [
      { id: 'a', visible: true, order: 0 },
      { id: 'zz', visible: false, order: 1 },
      { id: 'b', visible: true, order: 2 },
    ];
    const stored = storedSections(
      KNOWN,
      [
        { id: 'b', visible: true },
        { id: 'a', visible: false },
      ],
      previous,
    );
    expect(stored).toEqual([
      { id: 'b', visible: true, order: 0 },
      { id: 'zz', visible: false, order: 1 },
      { id: 'a', visible: false, order: 2 },
    ]);
  });
});

describe('mergeFields with a clash rule (Batch 8, D5)', () => {
  const base = { id: 'x', version: 1, defaultPeriod: 'month', defaultCurrency: null, sections: [] };
  it('still merges fields only one side changed', () => {
    const local = { ...base, defaultPeriod: 'week' };
    const server = { ...base, version: 2, defaultCurrency: 'USD' };
    expect(mergeFields(base, local, server, () => 'server')).toEqual({
      ok: true,
      merged: { ...server, defaultPeriod: 'week' },
    });
  });

  it('settles a clash by the rule instead of failing', () => {
    const local = { ...base, defaultPeriod: 'week' };
    const clashing = { ...base, version: 2, defaultPeriod: 'day', sections: [1] };
    expect(mergeFields(base, local, clashing)).toEqual({ ok: false, fields: ['defaultPeriod'] });
    expect(mergeFields(base, local, clashing, () => 'local')).toEqual({
      ok: true,
      merged: { ...clashing, defaultPeriod: 'week' },
    });
    expect(mergeFields(base, local, clashing, () => 'server')).toEqual({
      ok: true,
      merged: clashing,
    });
  });
});
