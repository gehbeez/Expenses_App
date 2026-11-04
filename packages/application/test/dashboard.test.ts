import { HistoryFilterSchema } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  createCategory,
  createWallet,
  dashboard,
  dismissChecklist,
  entryDetail,
  historyDays,
  openTransactionEditor,
  saveTransaction,
  transactionHistory,
  voidEntry,
  walletDetail,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xc000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile(); // clock starts 2026-11-04 09:00 UTC, Riyadh
  const add = async (over: Partial<TransactionForm>) => {
    const editor = await openTransactionEditor(ctx.deps, ctx.active, { action: 'create' });
    return saveTransaction(ctx.deps, ctx.active, editor, { ...editor.form, ...over }, key());
  };
  return { ...ctx, add };
}

describe('S02 dashboard (EP-012)', () => {
  it('shows the checklist until a wallet and an expense exist, or it is dismissed', async () => {
    const { deps, active, add } = await setup();
    let view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist).toEqual({
      visible: true,
      steps: [
        { id: 'wallet', done: false, optional: false },
        { id: 'expense', done: false, optional: false },
        { id: 'budget', done: false, optional: true },
      ],
    });
    expect(view.summary).toBeNull();
    const cash = await createWallet(
      deps,
      active,
      { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '100' },
      key(),
    );
    view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.steps[0]?.done).toBe(true);
    expect(view.checklist.visible).toBe(true);
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
    const ref = await add({ amount: '5', walletId: cash.id, categoryId: groceries.category.id });
    view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.visible).toBe(false);
    // Voiding it brings the step back: completion is derived from data.
    await voidEntry(deps, active, await entryDetail(active, ref), key());
    view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.visible).toBe(true);
    await dismissChecklist(deps, active);
    view = await dashboard(deps, active, { kind: 'month' }, null);
    expect(view.checklist.visible).toBe(false);
  });

  it('reconciles with the ledger and with S03 totals for the same period and currency', async () => {
    const { deps, active, add } = await setup();
    const cash = await createWallet(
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
    await createWallet(
      deps,
      active,
      { name: 'Travel', type: 'cash', currency: 'USD', openingBalance: '50' },
      key(),
    );
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
    const salary = editor.categories.income.find((o) => o.category.seedKey === 'salary')!;
    const food = await createCategory(deps, active, {
      kind: 'expense',
      name: 'Food & dining',
      parentId: null,
      icon: null,
      color: null,
    });
    const coffee = await createCategory(deps, active, {
      kind: 'expense',
      name: 'Coffee shops',
      parentId: food.id,
      icon: null,
      color: null,
    });
    await add({
      amount: '40',
      walletId: cash.id,
      categoryId: groceries.category.id,
      priority: 'essential',
    });
    await add({ amount: '12', walletId: cash.id, categoryId: coffee.id });
    await add({ amount: '8', walletId: cash.id, categoryId: food.id, excludeFromBalance: true });
    await add({
      type: 'income',
      amount: '3000',
      walletId: bank.id,
      categoryId: salary.category.id,
    });
    await add({
      type: 'transfer',
      amount: '100',
      walletId: bank.id,
      destinationWalletId: cash.id,
      categoryId: '',
    });

    const view = await dashboard(deps, active, { kind: 'month' }, 'SAR');
    expect(view.currencies).toEqual(['SAR', 'USD']);
    const s = view.summary!;
    expect(s.period).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(s.openingMinor).toBe(0); // the wallets opened this month
    const balances =
      (await walletDetail(active, cash.id)).balanceMinor +
      (await walletDetail(active, bank.id)).balanceMinor;
    expect(s.closingMinor).toBe(balances);
    expect(s.incomeMinor).toBe(300000);
    expect(s.expenseMinor).toBe(6000); // 40 + 12 + 8 (excluded from balance, still reported)
    const food$ = s.expenseCategories.find((c) => c.categoryId === food.id)!;
    expect(food$).toMatchObject({ directMinor: 800, totalMinor: 2000 });
    expect(view.categoryNames[coffee.id]).toBe('Coffee shops');
    expect(s.priorities).toEqual([
      { priority: 'essential', totalMinor: 4000 },
      { priority: null, totalMinor: 2000 },
    ]);
    // Same predicates as S03: the history day totals add up to the same income and expense.
    const page = await transactionHistory(
      active,
      HistoryFilterSchema.parse({ from: s.period.from, to: s.period.to }),
    );
    const totals = historyDays([page])
      .flatMap((d) => d.totals)
      .filter((t) => t.currency === 'SAR');
    expect(totals.reduce((a, t) => a + t.expenseMinor, 0)).toBe(s.expenseMinor);
    expect(totals.reduce((a, t) => a + t.incomeMinor, 0)).toBe(s.incomeMinor);

    const usd = (await dashboard(deps, active, { kind: 'week' }, 'USD')).summary!;
    expect(usd).toMatchObject({ currency: 'USD', closingMinor: 5000, expenseMinor: 0 });
    expect(usd.period).toEqual({ from: '2026-11-01', to: '2026-11-07' });
  });
});
