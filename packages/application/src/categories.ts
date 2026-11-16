// S11 category management (EP-015, ADR-017): two levels, archive instead of delete when used.
import type { Category, CategoryKind, Locale, Uuid } from '@expense-planner/contracts';
import { categoryTree, normalizeSearchText } from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { categoryName, type CategoryOption } from './transactions.ts';

export type CategoryField = 'name' | 'parent';

/**
 * Why a category action did not happen. `duplicate`: a sibling has the name; `depth`: the
 * parent is a subcategory, or a category with subcategories would become one; `archivedParent`:
 * the main category is archived; `inUse`: used by transactions or subcategories, so archive it;
 * `conflict`: changed elsewhere since the screen loaded (ADR-007).
 */
export type CategoryProblem =
  | CategoryField
  | 'duplicate'
  | 'depth'
  | 'archivedParent'
  | 'inUse'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  /** The account's categories have not arrived from sync yet (EP-020, adopted profile). */
  | 'syncPending';

export class CategoryError extends Error {
  constructor(
    readonly problem: CategoryProblem,
    message: string,
  ) {
    super(message);
    this.name = 'CategoryError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

async function guarded<T>(work: () => Promise<T>, validation: CategoryProblem): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new CategoryError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new CategoryError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new CategoryError('notFound', String(error));
    if (code === 'VALIDATION_ERROR') throw new CategoryError(validation, String(error));
    throw error;
  }
}

export interface CategoryEntry {
  category: Category;
  name: string;
  archived: boolean;
}

export interface CategoryGroup extends CategoryEntry {
  children: CategoryEntry[];
}

/** S11: each kind's main categories with their subcategories, archived ones included. */
export async function categoryOverview({
  session,
  profile,
}: OpenProfile): Promise<Record<CategoryKind, CategoryGroup[]>> {
  const all = await session.categories.list({ includeArchived: true });
  const entry = (category: Category): CategoryEntry => ({
    category,
    name: categoryName(category, profile.locale),
    archived: category.archivedAt !== null,
  });
  const groups = (kind: CategoryKind): CategoryGroup[] =>
    categoryTree(all, kind).map((node) => ({
      ...entry(node.category),
      children: node.children.map(entry),
    }));
  return { expense: groups('expense'), income: groups('income') };
}

/** Narrows S11 groups to names containing `query`; a matching main category keeps all. */
export function searchCategoryGroups(
  groups: readonly CategoryGroup[],
  query: string,
): CategoryGroup[] {
  const q = normalizeSearchText(query);
  if (q === '') return [...groups];
  const hit = (e: CategoryEntry) => namesIn(e.category).some((n) => n.includes(q));
  return groups.flatMap((g) => {
    if (hit(g)) return [g];
    const children = g.children.filter(hit);
    return children.length > 0 ? [{ ...g, children }] : [];
  });
}

/**
 * S04 search (EP-080): options whose name or main category's name matches, in the given
 * order. A built-in category matches in English and Arabic, whichever the app language is.
 */
export function searchCategoryOptions(
  options: readonly CategoryOption[],
  query: string,
): CategoryOption[] {
  const q = normalizeSearchText(query);
  if (q === '') return [];
  const byId = new Map(options.map((o) => [o.category.id, o.category]));
  const hit = (c: Category | undefined) => c !== undefined && namesIn(c).some((n) => n.includes(q));
  return options.filter((o) => hit(o.category) || hit(byId.get(o.mainId)));
}

export interface CategoryForm {
  kind: CategoryKind;
  name: string;
  /** Main category for a subcategory; null for a main category. */
  parentId: Uuid | null;
  icon: string | null;
  color: string | null;
}

const namesIn = (c: Category) =>
  c.name !== null
    ? [normalizeSearchText(c.name)]
    : (['en', 'ar'] as Locale[]).map((l) => normalizeSearchText(categoryName(c, l)));

/** First problem of an S11 form (ADR-017), checked before anything is written. */
export function categoryFormProblem(
  form: CategoryForm,
  all: readonly Category[],
  editingId: Uuid | null = null,
): CategoryProblem | null {
  const name = form.name.trim();
  if (name === '' || name.length > 80) return 'name';
  const live = all.filter((c) => c.deletedAt === null);
  if (form.parentId !== null) {
    const parent = live.find((c) => c.id === form.parentId);
    if (!parent || parent.kind !== form.kind || parent.id === editingId) return 'parent';
    if (parent.parentId !== null) return 'depth';
    if (editingId !== null && live.some((c) => c.parentId === editingId)) return 'depth';
    if (parent.archivedAt !== null) return 'archivedParent';
  }
  const wanted = normalizeSearchText(name);
  const clash = live.some(
    (c) =>
      c.id !== editingId &&
      c.kind === form.kind &&
      c.parentId === form.parentId &&
      namesIn(c).includes(wanted),
  );
  return clash ? 'duplicate' : null;
}

function check(form: CategoryForm, all: readonly Category[], editingId: Uuid | null) {
  const problem = categoryFormProblem(form, all, editingId);
  if (problem) throw new CategoryError(problem, `invalid category: ${problem}`);
}

export async function createCategory(
  deps: AppDeps,
  { session }: OpenProfile,
  form: CategoryForm,
): Promise<Category> {
  // An adopted profile waits for the account's categories (EP-021): a category made now
  // would duplicate one of them.
  if ((await session.cloud.link())?.awaitingData === true) {
    throw new CategoryError('syncPending', 'categories wait for sync');
  }
  check(form, await session.categories.list({ includeArchived: true }), null);
  const created = await guarded(
    () =>
      session.categories.create({
        kind: form.kind,
        name: form.name.trim(),
        parentId: form.parentId,
        icon: form.icon,
        color: form.color,
      }),
    'duplicate',
  );
  deps.events.emit(['categories']);
  return created;
}

/**
 * ADR-036: whether changing this category's main category must be confirmed first. If the
 * answer cannot be read, it asks anyway.
 */
export function categoryMoveNeedsConfirmation(
  { session }: OpenProfile,
  category: Category,
): Promise<boolean> {
  return session.categories.affectsRecords(category.id).catch(() => true);
}

/**
 * Renames, re-icons or moves a category. A built-in category keeps following the app
 * language until its name is changed (EP-007), so an unchanged name is not written.
 */
export async function updateCategory(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  category: Category,
  form: Omit<CategoryForm, 'kind'>,
): Promise<Category> {
  const full = { ...form, kind: category.kind };
  check(full, await session.categories.list({ includeArchived: true }), category.id);
  const renamed = form.name.trim() !== categoryName(category, profile.locale);
  const updated = await guarded(
    () =>
      session.categories.update(
        category.id,
        {
          ...(renamed ? { name: form.name.trim() } : {}),
          parentId: form.parentId,
          icon: form.icon,
          color: form.color,
        },
        category.version,
      ),
    'duplicate',
  );
  // A move changes the "Main › Sub" label that history shows, as well as report groups.
  deps.events.emit(
    form.parentId === category.parentId ? ['categories'] : ['categories', 'transactions'],
  );
  return updated;
}

export async function archiveCategory(deps: AppDeps, { session }: OpenProfile, c: Category) {
  const result = await guarded(() => session.categories.archive(c.id, c.version), 'inUse');
  deps.events.emit(['categories']);
  return result;
}

/** Restores a category; a subcategory of an archived main category waits for its parent. */
export async function unarchiveCategory(deps: AppDeps, { session }: OpenProfile, c: Category) {
  const result = await guarded(
    () => session.categories.unarchive(c.id, c.version),
    'archivedParent',
  );
  deps.events.emit(['categories']);
  return result;
}

/** Deletes (tombstones) an unused category; one in use must be archived (DECISIONS.md). */
export async function deleteCategory(deps: AppDeps, { session }: OpenProfile, c: Category) {
  await guarded(() => session.categories.delete(c.id, c.version), 'inUse');
  deps.events.emit(['categories']);
}

/** Moves a category one place among its siblings (Move up / Move down, accessible). */
export async function moveCategory(
  deps: AppDeps,
  { session }: OpenProfile,
  categoryId: Uuid,
  direction: 'up' | 'down',
): Promise<void> {
  const all = await session.categories.list({ includeArchived: true });
  const moving = all.find((c) => c.id === categoryId);
  if (!moving) return;
  const tree = categoryTree(all, moving.kind);
  const order = tree.flatMap((n) => [n.category, ...n.children]).map((c) => c.id);
  const siblings =
    moving.parentId === null
      ? tree.map((n) => n.category.id)
      : (tree.find((n) => n.category.id === moving.parentId)?.children.map((c) => c.id) ?? []);
  const at = siblings.indexOf(moving.id);
  const neighbour = siblings[direction === 'up' ? at - 1 : at + 1];
  if (neighbour === undefined) return;
  // Swap the two siblings' blocks; a main category moves together with its subcategories.
  const blockOf = (id: Uuid) =>
    moving.parentId === null
      ? [id, ...(tree.find((n) => n.category.id === id)?.children.map((c) => c.id) ?? [])]
      : [id];
  const first = direction === 'up' ? neighbour : moving.id;
  const second = direction === 'up' ? moving.id : neighbour;
  const a = blockOf(first);
  const b = blockOf(second);
  const start = order.indexOf(first);
  order.splice(start, a.length + b.length, ...b, ...a);
  await guarded(() => session.categories.reorder(moving.kind, order), 'conflict');
  deps.events.emit(['categories']);
}

/**
 * A node of the S04/S09 category picker (Phase 2, P2-3). Structurally a `TreeNode` of
 * packages/ui, built here from the editor's options. Depth comes from `parentId`, so a deeper
 * hierarchy would need no change; today it is two levels (ADR-017).
 */
export interface CategoryPickerNode {
  id: Uuid;
  label: string;
  /** Normalized names in both languages for a built-in category, for search (EP-080). */
  terms: readonly string[];
  children: readonly CategoryPickerNode[];
  /** Archived: listed only because the record uses it, and not selectable for another. */
  disabled: boolean;
  data: Category;
}

/** The picker tree of the given options, keeping their order at every level. */
export function categoryPickerTree(
  options: readonly CategoryOption[],
  { selectedId = null }: { selectedId?: Uuid | null } = {},
): CategoryPickerNode[] {
  const ids = new Set(options.map((o) => o.category.id));
  const build = (option: CategoryOption): CategoryPickerNode => ({
    id: option.category.id,
    label: option.name,
    terms: namesIn(option.category),
    children: options.filter((o) => o.category.parentId === option.category.id).map(build),
    disabled: option.category.archivedAt !== null && option.category.id !== selectedId,
    data: option.category,
  });
  return options
    .filter((o) => o.category.parentId === null || !ids.has(o.category.parentId))
    .map(build);
}

/**
 * Recently used categories (Phase 2, P2-2): derived from existing records, nothing stored.
 * The distinct categories of the latest `window` records, newest first, at most `limit`.
 */
export function recentCategoryIds(
  records: readonly { categoryId: Uuid | null; occurredAt: string }[],
  { limit = 6, window = 50 }: { limit?: number; window?: number } = {},
): Uuid[] {
  const latest = [...records]
    .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0))
    .slice(0, window);
  const out: Uuid[] = [];
  for (const r of latest) {
    if (r.categoryId !== null && !out.includes(r.categoryId)) out.push(r.categoryId);
    if (out.length === limit) break;
  }
  return out;
}
