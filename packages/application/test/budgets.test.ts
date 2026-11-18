import { describe, expect, it } from 'vitest';
import {
  BudgetError,
  archiveBudget,
  budgetFormOverlaps,
  budgetMonth,
  createCategory,
  createWallet,
  currentMonth,
  dashboard,
  openBudgetEditor,
  openTransactionEditor,
  saveBudget,
  saveTransaction,
  shiftMonth,
  unarchiveBudget,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xd000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile(); // 2026-11-04, Riyadh, SAR
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '5000' },
    key(),
  );
  const food = await createCategory(ctx.deps, ctx.active, {
    kind: 'expense',
    name: 'Food',
    parentId: null,
    icon: null,
    color: null,
  });
  const coffee = await createCategory(ctx.deps, ctx.active, {
    kind: 'expense',
    name: 'Coffee',
    parentId: food.id,
    icon: null,
    color: null,
  });
  const spend = async (amount: string, categoryId: string, over: Partial<TransactionForm> = {}) => {
    const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
    return saveTransaction(
      ctx.deps,
      ctx.active,
      editor,
      { ...editor.form, amount, walletId: cash.id, categoryId, ...over },
      key(),
    );
  };
  const make = async (name: string, amount: string, categoryIds: string[]) => {
    const editor = await openBudgetEditor(ctx.active, null);
    return saveBudget(ctx.deps, ctx.active, editor, { ...editor.form, name, amount, categoryIds });
  };
  return { ...ctx, cash, food, coffee, spend, make };
}

async function problemOf(work: Promise<unknown>) {
  try {
    await work;
    return null;
  } catch (error) {
    return error instanceof BudgetError ? error.problem : `unexpected ${String(error)}`;
  }
}

describe('S08/S09 budgets (EP-013)', () => {
  it('EP-082: card breakdown adds up, and is empty when it says nothing new', async () => {
    const { active, food, coffee, spend, make } = await setup();
    await make('Food', '500', [food.id]);
    await make('Just coffee', '100', [coffee.id]);
    const card = async (name: string) =>
      (await budgetMonth(active, '2026-11')).cards.find((c) => c.budget.name === name)!;
    await spend('40', food.id);
    expect((await card('Food')).breakdown).toEqual([]);
    await spend('15', coffee.id);
    const whole = await card('Food');
    expect(whole.breakdown.map((l) => [l.name, l.direct, l.spentMinor])).toEqual([
      ['Food', true, 4000],
      ['Food › Coffee', false, 1500],
    ]);
    expect(whole.breakdown.reduce((sum, l) => sum + l.spentMinor, 0)).toBe(whole.spentMinor);
    expect((await card('Just coffee')).breakdown).toEqual([]);
  });

  it('AT-05: a 1,000 SAR food budget with 850 SAR food expenses shows 85%, approaching', async () => {
    const { deps, active, food, coffee, spend, make } = await setup();
    await make('Food', '1000', [food.id]);
    await spend('500', food.id);
    await spend('350', coffee.id);
    const month = await budgetMonth(active, currentMonth(deps, active));
    expect(month.month).toBe('2026-11');
    expect(month.cards[0]).toMatchObject({
      spentMinor: 85000,
      remainingMinor: 15000,
      utilizationBp: 8500,
      status: 'approaching',
      categoryNames: ['Food'],
    });
    expect(month.totals).toEqual([
      { currency: 'SAR', budgetedMinor: 100000, spentMinor: 85000, leftMinor: 15000 },
    ]);
    // Another month shows nothing spent.
    const next = await budgetMonth(active, shiftMonth('2026-11', 1));
    expect(next.cards[0]?.spentMinor).toBe(0);
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('validates the form, refuses a category with an active budget and warns about nesting', async () => {
    const { deps, active, food, coffee, make } = await setup();
    const editor = await openBudgetEditor(active, null);
    const base = { ...editor.form, name: 'X', amount: '10', categoryIds: [food.id] };
    expect(await problemOf(saveBudget(deps, active, editor, { ...base, name: ' ' }))).toBe('name');
    expect(await problemOf(saveBudget(deps, active, editor, { ...base, amount: '0' }))).toBe(
      'amount',
    );
    expect(await problemOf(saveBudget(deps, active, editor, { ...base, amount: '1.234' }))).toBe(
      'amount',
    );
    expect(await problemOf(saveBudget(deps, active, editor, { ...base, categoryIds: [] }))).toBe(
      'categories',
    );
    const foodBudget = await make('Food', '1000', [food.id]);
    expect(await problemOf(make('Food again', '5', [food.id]))).toBe('taken');
    const fresh = await openBudgetEditor(active, null);
    expect(budgetFormOverlaps(fresh, { ...fresh.form, categoryIds: [coffee.id] })).toEqual([
      foodBudget,
    ]);
    const coffeeBudget = await make('Coffee', '200', [coffee.id]);
    const month = await budgetMonth(active, '2026-11');
    expect(month.cards.find((c) => c.budget.id === coffeeBudget.id)?.nested).toBe(true);
    expect(month.totals[0]?.budgetedMinor).toBe(100000); // the nested coffee budget is not added
  });

  it('edits recalculate the display only; archive and restore; the checklist step ticks', async () => {
    const { deps, active, food, spend, make } = await setup();
    let view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.steps.find((s) => s.id === 'budget')?.done).toBe(false);
    const budget = await make('Food', '100', [food.id]);
    const tx = await spend('90', food.id);
    const before = await active.session.transactions.get(tx.id);
    const editor = await openBudgetEditor(active, budget.id);
    expect(editor.form.amount).toBe('100.00');
    const edited = await saveBudget(deps, active, editor, { ...editor.form, amount: '200' });
    expect((await budgetMonth(active, '2026-11')).cards[0]?.utilizationBp).toBe(4500);
    expect(await active.session.transactions.get(tx.id)).toEqual(before);
    view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.steps.find((s) => s.id === 'budget')?.done).toBe(true);
    const archived = await archiveBudget(deps, active, edited);
    let month = await budgetMonth(active, '2026-11');
    expect(month.cards).toHaveLength(0);
    expect(month.archived.map((b) => b.id)).toEqual([budget.id]);
    await unarchiveBudget(deps, active, archived);
    month = await budgetMonth(active, '2026-11');
    expect(month.cards).toHaveLength(1);
  });
});
