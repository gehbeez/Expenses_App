import type { Category, CategoryKind } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import { categoryPickerTree, recentCategoryIds, type CategoryOption } from '../src/index.ts';

// Phase 2 PR 2A: the picker tree (P2-3, any depth) and recent categories (P2-2, nothing stored).

const at = '2026-11-16T09:00:00.000Z';
const base = {
  ownerId: 'p',
  createdAt: at,
  updatedAt: at,
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  kind: 'expense' as CategoryKind,
  icon: null,
  color: null,
  sortOrder: 0,
  archivedAt: null as string | null,
};

const option = (
  id: string,
  name: string | null,
  seedKey: 'transport' | null,
  parentId: string | null,
  extra: Partial<Category> = {},
): CategoryOption => ({
  category: { ...base, id, name, seedKey, parentId, ...extra } as Category,
  name: name ?? 'Transport',
  mainId: parentId ?? id,
  fullName: name ?? 'Transport',
});

describe('categoryPickerTree', () => {
  const options = [
    option('t', null, 'transport', null),
    option('p', 'Parking', null, 't'),
    option('f', 'Fuel', null, 't', { archivedAt: at }),
    option('h', 'Home', null, null),
  ];

  it('nests subcategories under their main category, keeping the order', () => {
    const tree = categoryPickerTree(options);
    expect(tree.map((n) => n.id)).toEqual(['t', 'h']);
    expect(tree[0]!.children.map((n) => n.id)).toEqual(['p', 'f']);
  });

  it('searches a built-in category in both languages', () => {
    const tree = categoryPickerTree(options);
    expect(tree[0]!.terms).toContain('transport');
    expect(tree[0]!.terms.some((t) => t.includes('المواصلات'))).toBe(true);
  });

  it('keeps an archived category listed but not selectable, unless it is the selected one', () => {
    expect(categoryPickerTree(options)[0]!.children[1]!.disabled).toBe(true);
    expect(categoryPickerTree(options, { selectedId: 'f' })[0]!.children[1]!.disabled).toBe(false);
  });

  it('places a category whose parent is not offered at the top level', () => {
    const tree = categoryPickerTree([option('p', 'Parking', null, 'missing')]);
    expect(tree.map((n) => n.id)).toEqual(['p']);
  });

  it('follows parentId to any depth', () => {
    const tree = categoryPickerTree([
      option('a', 'A', null, null),
      option('b', 'B', null, 'a'),
      option('c', 'C', null, 'b'),
    ]);
    expect(tree[0]!.children[0]!.children[0]!.id).toBe('c');
  });
});

describe('recentCategoryIds', () => {
  const r = (categoryId: string | null, day: number) => ({
    categoryId,
    occurredAt: `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  });

  it('lists distinct categories, newest first', () => {
    expect(recentCategoryIds([r('a', 1), r('b', 3), r('a', 5), r(null, 6), r('c', 2)])).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('stops at the limit and reads only the latest records', () => {
    const records = [r('old', 1), ...Array.from({ length: 10 }, (_, i) => r(`x${i}`, 10 + i))];
    expect(recentCategoryIds(records, { limit: 3 })).toEqual(['x9', 'x8', 'x7']);
    expect(recentCategoryIds(records, { window: 10 })).not.toContain('old');
  });
});
