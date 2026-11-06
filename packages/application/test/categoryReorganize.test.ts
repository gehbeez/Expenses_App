import { HistoryFilterSchema } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  CategoryError,
  budgetMonth,
  categoryMoveNeedsConfirmation,
  categoryName,
  categoryOverview,
  createCategory,
  createWallet,
  entryDetail,
  openBudgetEditor,
  openTransactionEditor,
  saveBudget,
  saveTransaction,
  statisticsView,
  transactionHistory,
  updateCategory,
  voidEntry,
  walletDetail,
  type CategoryGroup,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xe000;
const key = () => uuid(n++);

// ADR-036: starter subcategories for new profiles, and moving built-in categories.
async function setup() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const wallet = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const bank = await createWallet(
    deps,
    active,
    { name: 'Bank', type: 'bank', currency: 'SAR', openingBalance: '0' },
    key(),
  );
  const list = () => active.session.categories.list({ includeArchived: true });
  const seeded = async (seed: string) => {
    const found = (await list()).find((c) => c.seedKey === seed);
    if (!found) throw new Error(`no ${seed}`);
    return found;
  };
  const spend = async (amount: string, categoryId: string, over: Partial<TransactionForm> = {}) => {
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    return saveTransaction(
      deps,
      active,
      editor,
      { ...editor.form, amount, walletId: wallet.id, categoryId, ...over },
      key(),
    );
  };
  const move = async (seed: string, parentId: string | null) => {
    const c = await seeded(seed);
    return updateCategory(deps, active, c, {
      name: categoryName(c, 'en'),
      parentId,
      icon: c.icon,
      color: c.color,
    });
  };
  const ledger = async () => {
    return (await walletDetail(active, wallet.id)).history.map((h) => h.entry.id);
  };
  return { ...ctx, wallet, bank, list, seeded, spend, move, ledger };
}

const groupNamed = (groups: readonly CategoryGroup[], name: string) => {
  const found = groups.find((g) => g.name === name);
  if (!found) throw new Error(`no group ${name}`);
  return found;
};

describe('starter subcategories (ADR-036)', () => {
  it('a new profile has eight, under the right main categories, with both labels', async () => {
    const { active } = await setup();
    const overview = await categoryOverview(active);
    expect(overview.expense).toHaveLength(16);
    expect(overview.income).toHaveLength(5);
    const children = (name: string) =>
      groupNamed(overview.expense, name).children.map((c) => c.name);
    expect(children('Dining out')).toEqual(['Restaurants', 'Coffee']);
    expect(children('Transport')).toEqual(['Parking', 'Car maintenance']);
    expect(children('Utilities')).toEqual(['Electricity', 'Water']);
    expect(children('Housing & rent')).toEqual(['Rent', 'Home maintenance']);
    expect(children('Groceries')).toEqual([]);
  });

  it('can be renamed and archived, and a transaction may use a main category alone', async () => {
    const s = await setup();
    const rent = await s.seeded('housing_rent');
    const renamed = await updateCategory(s.deps, s.active, rent, {
      name: 'Flat rent',
      parentId: rent.parentId,
      icon: null,
      color: null,
    });
    expect(renamed.id).toBe(rent.id);
    expect(renamed.name).toBe('Flat rent');
    const housing = await s.seeded('housing');
    const ref = await s.spend('30', housing.id);
    const detail = await entryDetail(s.active, ref);
    expect(detail).toMatchObject({ category: { name: 'Housing & rent' } });
  });
});

describe('moving a built-in category (ADR-036)', () => {
  it('keeps ids and the ledger, and regroups reports and budgets with no double counting', async () => {
    const s = await setup();
    const groceries = await s.seeded('groceries');
    const food = await createCategory(s.deps, s.active, {
      kind: 'expense',
      name: 'Food',
      parentId: null,
      icon: null,
      color: null,
    });
    const onGroceries = await s.spend('40', groceries.id);
    const onFood = await s.spend('10', food.id);
    const budget = async (name: string, amount: string, categoryIds: string[]) => {
      const editor = await openBudgetEditor(s.active, null);
      return saveBudget(s.deps, s.active, editor, { ...editor.form, name, amount, categoryIds });
    };
    await budget('Food', '200', [food.id]);
    await budget('Groceries', '100', [groceries.id]);
    const month = '2026-11';
    const before = await budgetMonth(s.active, month);
    expect(before.totals[0]).toMatchObject({ budgetedMinor: 30000, spentMinor: 5000 });
    const ledgerBefore = await s.ledger();

    const moved = await s.move('groceries', food.id);

    expect(moved.id).toBe(groceries.id);
    expect(moved.seedKey).toBe('groceries');
    expect(await s.ledger()).toEqual(ledgerBefore);
    const detail = await entryDetail(s.active, onGroceries);
    if (detail.type !== 'transaction') throw new Error('type');
    expect(detail.transaction.categoryId).toBe(groceries.id);
    expect(detail.category?.fullName).toBe('Food › Groceries');
    expect((await entryDetail(s.active, onFood)).type).toBe('transaction');

    // The Groceries budget is now inside Food's: limits are not added, spending counts once.
    const after = await budgetMonth(s.active, month);
    expect(after.totals[0]).toMatchObject({ budgetedMinor: 20000, spentMinor: 5000 });
    const card = after.cards.find((c) => c.budget.name === 'Food');
    expect(card?.spentMinor).toBe(5000);

    const stats = await statisticsView(s.deps, s.active, {
      range: { kind: 'thisMonth' },
      currency: 'SAR',
      walletIds: [],
      categoryIds: [],
      unit: 'day',
    });
    const row = stats.stats?.expense.find((c) => c.categoryId === food.id);
    expect(row).toMatchObject({ directMinor: 1000, totalMinor: 5000 });
    expect(row?.subcategories).toEqual([{ categoryId: groceries.id, totalMinor: 4000 }]);
    expect(stats.stats?.expenseMinor).toBe(5000);

    // Moved back: everything returns, and nothing was posted.
    await s.move('groceries', null);
    expect(await s.ledger()).toEqual(ledgerBefore);
    expect((await budgetMonth(s.active, month)).totals[0]).toMatchObject({ budgetedMinor: 30000 });
  });

  it('asks only when a transaction or a budget names the category', async () => {
    const s = await setup();
    const asks = async (seed: string) =>
      categoryMoveNeedsConfirmation(s.active, await s.seeded(seed));
    expect(await asks('groceries')).toBe(false);
    expect(await asks('fuel')).toBe(false);
    await s.spend('10', (await s.seeded('groceries')).id);
    expect(await asks('groceries')).toBe(true);
    const editor = await openBudgetEditor(s.active, null);
    await saveBudget(s.deps, s.active, editor, {
      ...editor.form,
      name: 'Fuel',
      amount: '50',
      categoryIds: [(await s.seeded('fuel')).id],
    });
    expect(await asks('fuel')).toBe(true);
    // A voided transaction still shows the category in history, so it still asks.
    const voided = await s.spend('5', (await s.seeded('health')).id);
    await voidEntry(s.deps, s.active, await entryDetail(s.active, voided), key());
    expect(await asks('health')).toBe(true);
  });

  it('leaves every ledger row and transaction exactly as it was, and filters follow', async () => {
    const s = await setup();
    const groceries = await s.seeded('groceries');
    const transport = await s.seeded('transport');
    const ref = await s.spend('40', groceries.id);
    const rows = async () =>
      (await walletDetail(s.active, s.wallet.id)).history.map((h) => h.entry);
    const before = await rows();
    const record = async () => {
      const d = await entryDetail(s.active, ref);
      if (d.type !== 'transaction') throw new Error('type');
      return d.transaction;
    };
    const stored = await record();
    const balance = (await walletDetail(s.active, s.wallet.id)).balanceMinor;
    await s.move('groceries', transport.id);
    expect(await rows()).toEqual(before);
    expect(await record()).toEqual(stored);
    expect((await walletDetail(s.active, s.wallet.id)).balanceMinor).toBe(balance);
    const history = await transactionHistory(
      s.active,
      HistoryFilterSchema.parse({ categoryIds: [transport.id] }),
      null,
    );
    expect(history.rows.map((r) => r.ref.id)).toContain(ref.id);
  });

  it('a budget naming both the moved category and its new main counts each expense once', async () => {
    const s = await setup();
    const groceries = await s.seeded('groceries');
    const transport = await s.seeded('transport');
    const editor = await openBudgetEditor(s.active, null);
    await saveBudget(s.deps, s.active, editor, {
      ...editor.form,
      name: 'Both',
      amount: '500',
      categoryIds: [groceries.id, transport.id],
    });
    await s.spend('40', groceries.id);
    await s.spend('10', transport.id);
    await s.move('groceries', transport.id);
    const month = await budgetMonth(s.active, '2026-11');
    expect(month.cards[0]?.spentMinor).toBe(5000);
    expect(month.totals[0]).toMatchObject({ budgetedMinor: 50000, spentMinor: 5000 });
  });

  it('EP-082: the card breakdown follows a move and still adds up to spent', async () => {
    const s = await setup();
    const groceries = await s.seeded('groceries');
    const transport = await s.seeded('transport');
    const editor = await openBudgetEditor(s.active, null);
    await saveBudget(s.deps, s.active, editor, {
      ...editor.form,
      name: 'Transport',
      amount: '500',
      categoryIds: [transport.id],
    });
    await s.spend('10', transport.id);
    await s.spend('40', groceries.id);
    const card = async () => (await budgetMonth(s.active, '2026-11')).cards[0]!;
    expect((await card()).spentMinor).toBe(1000);
    await s.move('groceries', transport.id);
    const moved = await card();
    expect(moved.spentMinor).toBe(5000);
    expect(moved.breakdown.map((l) => [l.name, l.direct, l.spentMinor])).toEqual([
      ['Transport › Groceries', false, 4000],
      ['Transport', true, 1000],
    ]);
    expect(moved.breakdown.reduce((sum, l) => sum + l.spentMinor, 0)).toBe(moved.spentMinor);
  });

  it('rejects a third level, a cycle, another kind, and moving a main with subcategories', async () => {
    const s = await setup();
    const problem = async (work: Promise<unknown>) =>
      work.then(
        () => null,
        (e: unknown) => (e instanceof CategoryError ? e.problem : 'other'),
      );
    const dining = await s.seeded('dining');
    const coffee = await s.seeded('dining_coffee');
    const salary = await s.seeded('salary');
    expect(await problem(s.move('groceries', coffee.id))).toBe('depth');
    expect(await problem(s.move('dining', coffee.id))).toBe('depth');
    expect(await problem(s.move('dining', (await s.seeded('groceries')).id))).toBe('depth');
    expect(await problem(s.move('groceries', salary.id))).toBe('parent');
    expect(await problem(s.move('groceries', (await s.seeded('groceries')).id))).toBe('parent');
    expect((await s.seeded('dining')).parentId).toBeNull();
    expect((await s.seeded('dining')).version).toBe(dining.version);
  });

  it('a transfer fee still posts to the fee category after it moves (ADR-003)', async () => {
    const s = await setup();
    const fees = await s.seeded('fees');
    const other = await s.seeded('other_expense');
    await s.move('fees', other.id);
    const editor = await openTransactionEditor(s.deps, s.active, {
      action: 'create',
      type: 'transfer',
    });
    const ref = await saveTransaction(
      s.deps,
      s.active,
      editor,
      {
        ...editor.form,
        amount: '40',
        walletId: s.wallet.id,
        destinationWalletId: s.bank.id,
        fee: '2',
      },
      key(),
    );
    const detail = await entryDetail(s.active, ref);
    if (detail.type !== 'transfer' || !detail.fee) throw new Error('fee missing');
    expect(detail.fee.categoryId).toBe(fees.id);
  });
});
