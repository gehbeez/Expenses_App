import {
  DEFAULT_CATEGORIES,
  KNOWN_SCHEMA_VERSIONS,
  STARTER_SUBCATEGORIES,
  defaultCategoryLabel,
  type Category,
  type CategoryKind,
  type Locale,
  type Uuid,
} from '@expense-planner/contracts';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import { bySortOrder, type RepositoryContext } from './context.ts';

export interface NewCategory {
  kind: CategoryKind;
  name: string;
  parentId?: Uuid | null;
  icon?: string | null;
  color?: string | null;
}

/** Editable fields. The kind is fixed: income and expense categories never swap. */
export interface CategoryChanges {
  name?: string;
  parentId?: Uuid | null;
  icon?: string | null;
  color?: string | null;
}

/** Name shown to the user: the custom name, or the built-in label in `locale`. */
export function categoryDisplayName(category: Category, locale: Locale): string {
  if (category.name !== null) return category.name;
  return category.seedKey === null ? '' : defaultCategoryLabel(category.seedKey, locale);
}

const normalize = (name: string) => name.normalize('NFC').trim().toLocaleLowerCase('en');

/** Every name a category answers to; unnamed built-ins answer to both labels. */
function namesOf(category: Category): string[] {
  if (category.name !== null) return [normalize(category.name)];
  return (['en', 'ar'] as const).map((l) => normalize(categoryDisplayName(category, l)));
}

/**
 * Adds the built-in categories that are missing, inside the caller's transaction, so a new
 * profile and its categories commit together (EP-008). Running it again adds nothing, and a
 * built-in category the user deleted is not brought back.
 */
export async function seedDefaultCategoriesIn(
  tx: StoreTx,
  ctx: RepositoryContext,
): Promise<number> {
  const all = await readAll(tx, 'categories', ctx.ownerId);
  const seeded = new Set(all.map((c) => c.seedKey));
  const live = all.filter((c) => c.deletedAt === null);
  let created = 0;
  for (const def of DEFAULT_CATEGORIES) {
    if (seeded.has(def.key)) continue;
    const now = ctx.now();
    const category: Category = {
      id: ctx.ids.newId(),
      ownerId: ctx.ownerId,
      createdAt: now,
      updatedAt: now,
      schemaVersion: KNOWN_SCHEMA_VERSIONS.categories,
      version: 0,
      deletedAt: null,
      deviceId: ctx.deviceId,
      kind: def.kind,
      name: null,
      seedKey: def.key,
      parentId: null,
      icon: def.icon,
      color: null,
      sortOrder: nextPosition(live, def.kind),
      archivedAt: null,
    };
    await tx.put('categories', category, null);
    live.push(category);
    created++;
  }
  return created;
}

/**
 * ADR-036: adds the starter subcategories to a profile being created. Only profile creation
 * calls this, so an existing profile never gains any. Running it again adds nothing, a
 * deleted one is not brought back, and one whose main category is gone is left out.
 */
export async function seedStarterSubcategoriesIn(
  tx: StoreTx,
  ctx: RepositoryContext,
): Promise<number> {
  const all = await readAll(tx, 'categories', ctx.ownerId);
  const seeded = new Set(all.map((c) => c.seedKey));
  const live = all.filter((c) => c.deletedAt === null);
  let created = 0;
  for (const def of STARTER_SUBCATEGORIES) {
    const parent = live.find((c) => c.seedKey === def.parent && c.parentId === null);
    if (seeded.has(def.key) || !parent) continue;
    const now = ctx.now();
    const category: Category = {
      id: ctx.ids.newId(),
      ownerId: ctx.ownerId,
      createdAt: now,
      updatedAt: now,
      schemaVersion: KNOWN_SCHEMA_VERSIONS.categories,
      version: 0,
      deletedAt: null,
      deviceId: ctx.deviceId,
      kind: parent.kind,
      name: null,
      seedKey: def.key,
      parentId: parent.id,
      icon: null,
      color: null,
      sortOrder: nextPosition(live, parent.kind),
      archivedAt: null,
    };
    await tx.put('categories', category, null);
    live.push(category);
    created++;
  }
  return created;
}

/**
 * Categories (S11): two levels with names unique within a kind and parent (ADR-017); a
 * category in use cannot be deleted, only archived.
 */
export class CategoryRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  async list(
    options: { kind?: CategoryKind; includeArchived?: boolean } = {},
  ): Promise<Category[]> {
    const all = await this.store.transaction((tx) => readAll(tx, 'categories', this.ctx.ownerId));
    return all
      .filter(
        (c) =>
          c.deletedAt === null &&
          (options.kind === undefined || c.kind === options.kind) &&
          (options.includeArchived || c.archivedAt === null),
      )
      .sort((a, b) => (a.kind === b.kind ? bySortOrder(a, b) : a.kind < b.kind ? -1 : 1));
  }

  /** A category by id, archived ones included, so history stays readable (S11). */
  async get(id: Uuid): Promise<Category | null> {
    const category = await this.store.transaction((tx) => tx.get('categories', id));
    return category && category.deletedAt === null ? category : null;
  }

  create(input: NewCategory): Promise<Category> {
    return this.store.transaction(async (tx) => {
      const all = await this.live(tx);
      const now = this.ctx.now();
      const category: Category = {
        id: this.ctx.ids.newId(),
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: KNOWN_SCHEMA_VERSIONS.categories,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        kind: input.kind,
        name: input.name.trim(),
        seedKey: null,
        parentId: input.parentId ?? null,
        icon: input.icon ?? null,
        color: input.color ?? null,
        sortOrder: nextPosition(all, input.kind),
        archivedAt: null,
      };
      this.checkRules(category, all);
      await tx.put('categories', category, null);
      return category;
    });
  }

  update(id: Uuid, changes: CategoryChanges, expectedVersion: number): Promise<Category> {
    return this.write(id, expectedVersion, (c) => ({
      ...c,
      ...(changes.name === undefined ? {} : { name: changes.name.trim() }),
      ...(changes.parentId === undefined ? {} : { parentId: changes.parentId }),
      ...(changes.icon === undefined ? {} : { icon: changes.icon }),
      ...(changes.color === undefined ? {} : { color: changes.color }),
    }));
  }

  archive(id: Uuid, expectedVersion: number): Promise<Category> {
    return this.write(id, expectedVersion, (c) => ({ ...c, archivedAt: this.ctx.now() }));
  }

  unarchive(id: Uuid, expectedVersion: number): Promise<Category> {
    return this.write(id, expectedVersion, (c) => ({ ...c, archivedAt: null }));
  }

  /** Sets the order of one kind's categories; `ids` must list each of them once. */
  async reorder(kind: CategoryKind, ids: readonly Uuid[]): Promise<void> {
    await this.store.transaction(async (tx) => {
      const ofKind = (await this.live(tx)).filter((c) => c.kind === kind);
      const known = new Set(ofKind.map((c) => c.id));
      if (
        ids.length !== known.size ||
        new Set(ids).size !== ids.length ||
        !ids.every((i) => known.has(i))
      ) {
        throw new StoreError('VALIDATION_ERROR', `reorder must list every ${kind} category once`);
      }
      for (const category of ofKind) {
        const sortOrder = ids.indexOf(category.id);
        if (sortOrder !== category.sortOrder) {
          await tx.put('categories', this.touched({ ...category, sortOrder }), category.version);
        }
      }
    });
  }

  /** ADR-036: a move regroups reports and budgets only when something names this category. */
  async affectsRecords(id: Uuid): Promise<boolean> {
    return this.store.transaction(async (tx) => {
      const used = (await readAll(tx, 'transactions', this.ctx.ownerId)).some(
        (t) => t.categoryId === id,
      );
      if (used) return true;
      return (await readAll(tx, 'budgets', this.ctx.ownerId)).some(
        (b) => b.deletedAt === null && b.categoryIds.includes(id),
      );
    });
  }

  /** Tombstones an unused category; one used by transactions or as a parent is archived instead. */
  async delete(id: Uuid, expectedVersion: number): Promise<void> {
    await this.store.transaction(async (tx) => {
      const category = await this.existing(tx, id);
      const usedByTransactions = (await readAll(tx, 'transactions', this.ctx.ownerId)).some(
        (t) => t.categoryId === id,
      );
      const hasChildren = (await this.live(tx)).some((c) => c.parentId === id);
      if (usedByTransactions || hasChildren) {
        throw new StoreError(
          'VALIDATION_ERROR',
          'this category is in use; archive it or move its transactions first',
        );
      }
      await tx.put(
        'categories',
        this.touched({ ...category, deletedAt: this.ctx.now() }),
        expectedVersion,
      );
    });
  }

  /**
   * Adds the built-in categories that are missing. Running it again adds nothing, and a
   * built-in category the user deleted is not brought back.
   */
  seedDefaults(): Promise<number> {
    return this.store.transaction((tx) => seedDefaultCategoriesIn(tx, this.ctx));
  }

  private live(tx: StoreTx): Promise<Category[]> {
    return readAll(tx, 'categories', this.ctx.ownerId).then((all) =>
      all.filter((c) => c.deletedAt === null),
    );
  }

  private async existing(tx: StoreTx, id: Uuid): Promise<Category> {
    const category = await tx.get('categories', id);
    if (!category || category.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `category ${id} not found`);
    }
    return category;
  }

  /** S11: unique name within the kind; parent of the same kind; no cycles. */
  /**
   * ADR-017: two levels at most, parents of the same kind and live, names unique (ignoring
   * case and both built-in labels) within the same kind and parent.
   */
  private checkRules(category: Category, all: readonly Category[]): void {
    const siblings = all.filter(
      (c) => c.id !== category.id && c.kind === category.kind && c.parentId === category.parentId,
    );
    const taken = new Set(siblings.flatMap(namesOf));
    if (namesOf(category).some((n) => taken.has(n))) {
      throw new StoreError('VALIDATION_ERROR', `a ${category.kind} category with this name exists`);
    }
    if (category.parentId === null) return;
    if (category.parentId === category.id) {
      throw new StoreError('VALIDATION_ERROR', 'a category cannot be inside itself');
    }
    const parent = all.find((c) => c.id === category.parentId);
    if (!parent)
      throw new StoreError('NOT_FOUND', `parent category ${category.parentId} not found`);
    if (parent.kind !== category.kind) {
      throw new StoreError('VALIDATION_ERROR', 'a parent category must be of the same kind');
    }
    if (parent.parentId !== null) {
      throw new StoreError('VALIDATION_ERROR', 'a subcategory cannot have subcategories');
    }
    if (all.some((c) => c.id !== category.id && c.parentId === category.id)) {
      throw new StoreError(
        'VALIDATION_ERROR',
        'a category with subcategories cannot become a subcategory',
      );
    }
    if (parent.archivedAt !== null && category.archivedAt === null) {
      throw new StoreError('VALIDATION_ERROR', 'the main category is archived');
    }
  }

  private touched(category: Category): Category {
    return {
      ...category,
      version: category.version + 1,
      updatedAt: this.ctx.now(),
      deviceId: this.ctx.deviceId,
      schemaVersion: KNOWN_SCHEMA_VERSIONS.categories,
    };
  }

  private write(
    id: Uuid,
    expectedVersion: number,
    change: (c: Category) => Category,
  ): Promise<Category> {
    return this.store.transaction(async (tx) => {
      const all = await this.live(tx);
      const changed = this.touched(change(await this.existing(tx, id)));
      this.checkRules(changed, all);
      await tx.put('categories', changed, expectedVersion);
      return changed;
    });
  }
}

function nextPosition(all: readonly Category[], kind: CategoryKind): number {
  return all.filter((c) => c.kind === kind).reduce((max, c) => Math.max(max, c.sortOrder + 1), 0);
}
