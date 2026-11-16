import { describe, expect, it } from 'vitest';
import { branchIds, filterTree, flattenTree, pathTo, type TreeNode } from '../src/index.ts';

const n = (id: string, children: TreeNode[] = []): TreeNode => ({
  id,
  label: id,
  terms: [id.toLowerCase()],
  children,
});

// Three levels, beyond today's two (P2-3): the helpers must not care.
const tree = [
  n('Food', [n('Groceries', [n('Supermarket'), n('Bakery')]), n('Restaurants')]),
  n('Transport', [n('Fuel')]),
];

describe('tree helpers (any depth)', () => {
  it('keeps a match with its ancestors and drops other branches', () => {
    const out = filterTree(tree, 'bakery');
    expect(out.map((x) => x.id)).toEqual(['Food']);
    expect(out[0]!.children.map((x) => x.id)).toEqual(['Groceries']);
    expect(out[0]!.children[0]!.children.map((x) => x.id)).toEqual(['Bakery']);
  });

  it('keeps every descendant of a matching node', () => {
    const out = filterTree(tree, 'groceries');
    expect(flattenTree(out).map((x) => x.id)).toEqual([
      'Food',
      'Groceries',
      'Supermarket',
      'Bakery',
    ]);
  });

  it('returns the tree unchanged for an empty query and nothing for no match', () => {
    expect(filterTree(tree, '')).toHaveLength(2);
    expect(filterTree(tree, 'zzz')).toEqual([]);
  });

  it('finds the path to a node at any depth', () => {
    expect(pathTo(tree, 'Bakery').map((x) => x.id)).toEqual(['Food', 'Groceries', 'Bakery']);
    expect(pathTo(tree, 'nope')).toEqual([]);
  });

  it('lists branch ids', () => {
    expect(branchIds(tree)).toEqual(['Food', 'Groceries', 'Transport']);
  });
});
