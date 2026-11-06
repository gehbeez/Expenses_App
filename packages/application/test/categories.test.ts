import { HistoryFilterSchema } from '@expense-planner/contracts';
import { historyIdOf } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import {
  CategoryError,
  archiveCategory,
  categoryFormProblem,
  categoryOverview,
  createCategory,
  createWallet,
  deleteCategory,
  historyFilterOptions,
  moveCategory,
  openTransactionEditor,
  saveTransaction,
  searchCategoryGroups,
  searchCategoryOptions,
  transactionHistory,
  unarchiveCategory,
  updateCategory,
  type CategoryForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x7000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile();
  const wallet = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '5000' },
    key(),
  );
  const form = (over: Partial<CategoryForm>): CategoryForm => ({
    kind: 'expense',
    name: 'X',
    parentId: null,
    icon: null,
    color: null,
    ...over,
  });
  const food = await createCategory(ctx.deps, ctx.active, form({ name: 'Food & dining' }));
  const coffee = await createCategory(
    ctx.deps,
    ctx.active,
    form({ name: 'Coffee shops', parentId: food.id }),
  );
  const restaurants = await createCategory(
    ctx.deps,
    ctx.active,
    form({ name: 'Restaurants', parentId: food.id }),
  );
  return { ...ctx, wallet, form, food, coffee, restaurants };
}

async function problemOf(work: Promise<unknown>) {
  try {
    await work;
    return null;
  } catch (error) {
    return error instanceof CategoryError ? error.problem : `unexpected ${String(error)}`;
  }
}

describe('S11 categories (EP-015, ADR-017)', () => {
  it('S04 search matches both levels and, for built-ins, both languages (EP-080)', () => {
    const at = '2026-11-06T00:00:00.000Z';
    const base = {
      ownerId: 'p',
      createdAt: at,
      updatedAt: at,
      schemaVersion: 2,
      version: 0,
      deletedAt: null,
      deviceId: 'd',
      kind: 'expense' as const,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
    };
    const option = (
      id: string,
      name: string | null,
      seedKey: 'transport' | null,
      parentId: string | null,
      fullName: string,
    ) => ({
      category: { ...base, id, name, seedKey, parentId },
      name: name ?? fullName,
      mainId: parentId ?? id,
      fullName,
    });
    const options = [
      option('t', null, 'transport', null, 'Transport'),
      option('p', 'Parking', null, 't', 'Transport › Parking'),
      option('h', 'Home', null, null, 'Home'),
    ];
    const names = (q: string) => searchCategoryOptions(options, q).map((o) => o.fullName);
    expect(names('')).toEqual([]);
    expect(names('  ')).toEqual([]);
    expect(names('park')).toEqual(['Transport › Parking']);
    expect(names('TRANSPORT')).toEqual(['Transport', 'Transport › Parking']);
    expect(names('المواصلات')).toEqual(['Transport', 'Transport › Parking']);
    expect(names('nothing')).toEqual([]);
  });

  it('shows main categories with their subcategories, and searches both levels', async () => {
    const { active, food, emitted } = await setup();
    const overview = await categoryOverview(active);
    const group = overview.expense.find((g) => g.category.id === food.id)!;
    expect(group.children.map((c) => c.name)).toEqual(['Coffee shops', 'Restaurants']);
    expect(overview.expense).toHaveLength(17); // 16 built-in + Food & dining
    expect(overview.income).toHaveLength(5);
    expect(searchCategoryGroups(overview.expense, 'coffee').map((g) => g.name)).toEqual([
      'Dining out', // the starter subcategory (ADR-036)
      'Food & dining',
    ]);
    expect(searchCategoryGroups(overview.expense, 'coffee')[0]?.children).toHaveLength(1);
    expect(searchCategoryGroups(overview.expense, 'food')[0]?.children).toHaveLength(2);
    expect(emitted.flat()).toContain('categories');
  });

  it('rejects empty, duplicate, third-level and wrong-type categories', async () => {
    const { deps, active, form, food, coffee } = await setup();
    expect(await problemOf(createCategory(deps, active, form({ name: '  ' })))).toBe('name');
    expect(
      await problemOf(
        createCategory(deps, active, form({ name: 'COFFEE shops', parentId: food.id })),
      ),
    ).toBe('duplicate');
    // A built-in name in either language is taken at the top level.
    expect(await problemOf(createCategory(deps, active, form({ name: 'البقالة' })))).toBe(
      'duplicate',
    );
    expect(
      await problemOf(
        createCategory(deps, active, form({ name: 'Espresso', parentId: coffee.id })),
      ),
    ).toBe('depth');
    expect(
      await problemOf(
        createCategory(deps, active, form({ kind: 'income', name: 'Tips', parentId: food.id })),
      ),
    ).toBe('parent');
    // Food has subcategories, so it cannot move under another main category.
    const trips = await createCategory(deps, active, form({ name: 'Trips' }));
    expect(
      await problemOf(
        updateCategory(deps, active, food, {
          ...form({ name: 'Food & dining' }),
          parentId: trips.id,
        }),
      ),
    ).toBe('depth');
  });

  it('edits, moves a subcategory, archives and restores in parent order', async () => {
    const { deps, active, form, food, coffee } = await setup();
    const trips = await createCategory(deps, active, form({ name: 'Trips' }));
    const moved = await updateCategory(deps, active, coffee, {
      ...form({ name: 'Coffee shops' }),
      parentId: trips.id,
      color: '#7a4b2a',
    });
    expect(moved.parentId).toBe(trips.id);
    expect(moved.color).toBe('#7a4b2a');
    const archivedFood = await archiveCategory(deps, active, food);
    const restaurants = (await active.session.categories.list({ includeArchived: true })).find(
      (c) => c.name === 'Restaurants',
    )!;
    const archivedSub = await archiveCategory(deps, active, restaurants);
    expect(await problemOf(unarchiveCategory(deps, active, archivedSub))).toBe('archivedParent');
    await unarchiveCategory(deps, active, archivedFood);
    expect((await unarchiveCategory(deps, active, archivedSub)).archivedAt).toBeNull();
  });

  it('keeps a renamed built-in name and leaves an untouched one following the language', async () => {
    const { deps, active } = await setup();
    const overview = await categoryOverview(active);
    const groceries = overview.expense.find((g) => g.category.seedKey === 'groceries')!;
    const recoloured = await updateCategory(deps, active, groceries.category, {
      name: 'Groceries',
      parentId: null,
      icon: null,
      color: '#2a7a4b',
    });
    expect(recoloured.name).toBeNull(); // still the bilingual built-in label
  });

  it('moves categories among their siblings; a main category takes its subcategories along', async () => {
    const { deps, active, food, coffee, restaurants } = await setup();
    await moveCategory(deps, active, restaurants.id, 'up');
    let group = (await categoryOverview(active)).expense.find((g) => g.category.id === food.id)!;
    expect(group.children.map((c) => c.category.id)).toEqual([restaurants.id, coffee.id]);
    const before = (await categoryOverview(active)).expense.map((g) => g.category.id);
    await moveCategory(deps, active, food.id, 'up');
    const after = (await categoryOverview(active)).expense.map((g) => g.category.id);
    expect(after.indexOf(food.id)).toBe(before.indexOf(food.id) - 1);
    group = (await categoryOverview(active)).expense.find((g) => g.category.id === food.id)!;
    expect(group.children.map((c) => c.category.id)).toEqual([restaurants.id, coffee.id]);
    await moveCategory(deps, active, restaurants.id, 'up'); // already first: nothing happens
  });

  it('deletes only unused categories; used ones are archived', async () => {
    const { deps, active, food, coffee, wallet } = await setup();
    expect(await problemOf(deleteCategory(deps, active, food))).toBe('inUse'); // has children
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    await saveTransaction(
      deps,
      active,
      editor,
      { ...editor.form, amount: '12', walletId: wallet.id, categoryId: coffee.id },
      key(),
    );
    expect(await problemOf(deleteCategory(deps, active, coffee))).toBe('inUse');
    const unused = await createCategory(deps, active, {
      kind: 'income',
      name: 'Prizes',
      parentId: null,
      icon: null,
      color: null,
    });
    await deleteCategory(deps, active, unused);
    expect(await active.session.categories.get(unused.id)).toBeNull();
  });

  it('checks forms without writing anything', async () => {
    const { active, food } = await setup();
    const all = await active.session.categories.list({ includeArchived: true });
    expect(
      categoryFormProblem(
        { kind: 'expense', name: 'Bakery', parentId: food.id, icon: null, color: null },
        all,
      ),
    ).toBeNull();
    expect(
      categoryFormProblem(
        { kind: 'expense', name: 'x'.repeat(81), parentId: null, icon: null, color: null },
        all,
      ),
    ).toBe('name');
  });
});

describe('transactions with the hierarchy (S04, S03)', () => {
  it('offers main categories and subcategories with full names; archived ones are hidden', async () => {
    const { deps, active, food, coffee, restaurants } = await setup();
    await archiveCategory(deps, active, restaurants);
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const coffeeOption = editor.categories.expense.find((o) => o.category.id === coffee.id)!;
    expect(coffeeOption.mainId).toBe(food.id);
    expect(coffeeOption.fullName).toBe('Food & dining › Coffee shops');
    expect(editor.categories.expense.some((o) => o.category.id === restaurants.id)).toBe(false);
    // Tree order: Food & dining is followed by its subcategory.
    const ids = editor.categories.expense.map((o) => o.category.id);
    expect(ids.indexOf(coffee.id)).toBe(ids.indexOf(food.id) + 1);
  });

  it('saves with a main category or a subcategory; filters on a main category include both', async () => {
    const { deps, active, food, coffee, wallet } = await setup();
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const base = { ...editor.form, walletId: wallet.id };
    const direct = await saveTransaction(
      deps,
      active,
      editor,
      { ...base, amount: '200', categoryId: food.id },
      key(),
    );
    const editor2 = await openTransactionEditor(deps, active, { action: 'create' });
    const sub = await saveTransaction(
      deps,
      active,
      editor2,
      { ...editor2.form, walletId: wallet.id, amount: '100', categoryId: coffee.id },
      key(),
    );
    const byFood = await transactionHistory(
      active,
      HistoryFilterSchema.parse({ categoryIds: [food.id] }),
    );
    expect(new Set(byFood.items.map(historyIdOf))).toEqual(new Set([direct.id, sub.id]));
    const byCoffee = await transactionHistory(
      active,
      HistoryFilterSchema.parse({ categoryIds: [coffee.id] }),
    );
    expect(byCoffee.items.map(historyIdOf)).toEqual([sub.id]);
    expect(byCoffee.rows[0]?.categoryName).toBe('Food & dining › Coffee shops');
    // Searching the main category's name finds the subcategory's transaction too.
    const byText = await transactionHistory(active, HistoryFilterSchema.parse({ text: 'dining' }));
    expect(byText.items).toHaveLength(2);
    const options = await historyFilterOptions(active);
    expect(options.categories.expense.map((c) => c.name)).toContain('Food & dining › Coffee shops');
  });

  it('keeps an archived category on an edited transaction', async () => {
    const { deps, active, coffee, wallet } = await setup();
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const saved = await saveTransaction(
      deps,
      active,
      editor,
      { ...editor.form, walletId: wallet.id, amount: '9', categoryId: coffee.id },
      key(),
    );
    await archiveCategory(deps, active, coffee);
    const edit = await openTransactionEditor(deps, active, { action: 'edit', ref: saved });
    expect(edit.form.categoryId).toBe(coffee.id);
    expect(edit.categories.expense.some((o) => o.category.id === coffee.id)).toBe(true);
    const duplicate = await openTransactionEditor(deps, active, {
      action: 'duplicate',
      ref: saved,
    });
    expect(duplicate.form.categoryId).toBe('');
  });
});
