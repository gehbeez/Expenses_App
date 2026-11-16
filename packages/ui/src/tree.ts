// A selectable tree of any depth (P2-3, owner 2026-11-16): today's categories have two levels
// (ADR-017), but nothing here assumes it, so a deeper hierarchy needs no rewrite.

export interface TreeNode<T = unknown> {
  id: string;
  label: string;
  /** Search terms, already normalized by the caller (e.g. both languages' names). */
  terms: readonly string[];
  children: readonly TreeNode<T>[];
  /** Shown but not selectable, e.g. an archived category (today's rules decide). */
  disabled?: boolean;
  data?: T;
}

/**
 * Nodes matching `query` (already normalized) with their ancestors. A matching node keeps all
 * its descendants; a non-matching node keeps only branches that lead to a match. An empty query
 * returns the tree unchanged.
 */
export function filterTree<T>(nodes: readonly TreeNode<T>[], query: string): TreeNode<T>[] {
  if (query === '') return [...nodes];
  return nodes.flatMap((node) => {
    if (node.terms.some((term) => term.includes(query))) return [node];
    const children = filterTree(node.children, query);
    return children.length > 0 ? [{ ...node, children }] : [];
  });
}

/** The nodes from a root down to `id`, or an empty list when `id` is not in the tree. */
export function pathTo<T>(nodes: readonly TreeNode<T>[], id: string): TreeNode<T>[] {
  for (const node of nodes) {
    if (node.id === id) return [node];
    const below = pathTo(node.children, id);
    if (below.length > 0) return [node, ...below];
  }
  return [];
}

/** Ids of every node that has children, e.g. to open all branches while searching. */
export function branchIds<T>(nodes: readonly TreeNode<T>[]): string[] {
  return nodes.flatMap((n) => (n.children.length > 0 ? [n.id, ...branchIds(n.children)] : []));
}

/** Every node, depth first, in display order. */
export function flattenTree<T>(nodes: readonly TreeNode<T>[]): TreeNode<T>[] {
  return nodes.flatMap((n) => [n, ...flattenTree(n.children)]);
}
