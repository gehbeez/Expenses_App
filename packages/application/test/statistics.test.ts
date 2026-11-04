import { HistoryFilterSchema } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  createCategory,
  createWallet,
  historyDays,
  openTransactionEditor,
  rangePeriod,
  saveTransaction,
  statisticsView,
  transactionHistory,
  type HistoryPage,
  type OpenProfile,
  type StatisticsQuery,
  type TransactionForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xe000;
const key = () => uuid(n++);

async function allPages(active: OpenProfile, filter: Parameters<typeof transactionHistory>[1]) {
  const pages: HistoryPage[] = [];
  let after: string | null = null;
  do {
    const page = await transactionHistory(active, filter, after);
    pages.push(page);
    after = page.next;
  } while (after !== null);
  return pages;
}

describe('S10 statistics (EP-014)', () => {
  it('presets cover this month, the last 3 months and this year', () => {
    expect(rangePeriod({ kind: 'thisMonth' }, '2026-11-04')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(rangePeriod({ kind: 'last3Months' }, '2026-01-15')).toEqual({
      from: '2025-11-01',
      to: '2026-01-31',
    });
    expect(rangePeriod({ kind: 'thisYear' }, '2026-11-04')).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    });
  });

  it('reconciles with S03 for the same filters, averages from the first entry to today', async () => {
    const ctx = await onboardedProfile(); // today 2026-11-04 in Riyadh
    const { deps, active } = ctx;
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
    const food = await createCategory(deps, active, {
      kind: 'expense',
      name: 'Food',
      parentId: null,
      icon: null,
      color: null,
    });
    const coffee = await createCategory(deps, active, {
      kind: 'expense',
      name: 'Coffee',
      parentId: food.id,
      icon: null,
      color: null,
    });
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const salary = editor.categories.income.find((o) => o.category.seedKey === 'salary')!;
    const add = async (over: Partial<TransactionForm>) => {
      const e = await openTransactionEditor(deps, active, { action: 'create' });
      return saveTransaction(deps, active, e, { ...e.form, ...over }, key());
    };
    await add({ amount: '30', walletId: cash.id, categoryId: coffee.id });
    await add({ amount: '20', walletId: bank.id, categoryId: food.id });
    await add({ type: 'income', amount: '400', walletId: bank.id, categoryId: salary.category.id });

    const query: StatisticsQuery = {
      range: { kind: 'thisMonth' },
      currency: null,
      walletIds: [],
      categoryIds: [],
      unit: 'day',
    };
    const view = await statisticsView(deps, active, query);
    const s = view.stats!;
    expect([s.incomeMinor, s.expenseMinor]).toEqual([40000, 5000]);
    expect(s.expense[0]).toMatchObject({
      categoryId: food.id,
      directMinor: 2000,
      totalMinor: 5000,
    });
    expect(view.categoryNames[coffee.id]).toBe('Coffee');
    // Coverage: the wallets opened today, and today is the last covered day.
    expect(s.coverage).toEqual({ from: '2026-11-04', to: '2026-11-04' });
    expect(s.daily).toEqual({ incomeMinor: 40000, expenseMinor: 5000 });
    expect(s.buckets).toHaveLength(1);

    // Same filters in S03 give the same totals.
    const same = HistoryFilterSchema.parse({ from: s.period.from, to: s.period.to });
    const totals = historyDays(await allPages(active, same)).flatMap((d) => d.totals);
    expect(totals.reduce((a, t) => a + t.expenseMinor, 0)).toBe(s.expenseMinor);
    expect(totals.reduce((a, t) => a + t.incomeMinor, 0)).toBe(s.incomeMinor);

    // Wallet and category filters reconcile too.
    const byWallet = (await statisticsView(deps, active, { ...query, walletIds: [cash.id] }))
      .stats!;
    expect(byWallet.expenseMinor).toBe(3000);
    const byFood = (await statisticsView(deps, active, { ...query, categoryIds: [food.id] }))
      .stats!;
    const foodHistory = HistoryFilterSchema.parse({
      from: s.period.from,
      to: s.period.to,
      categoryIds: [food.id],
    });
    const foodTotals = historyDays(await allPages(active, foodHistory)).flatMap((d) => d.totals);
    expect(byFood.expenseMinor).toBe(foodTotals.reduce((a, t) => a + t.expenseMinor, 0));
    expect(byFood.incomeMinor).toBe(0);
    expect(view.currencies).toEqual(['SAR']);
    expect(view.wallets.map((w) => w.name)).toEqual(['Cash (SAR)', 'Bank (SAR)']);
  });

  it('has no statistics without wallets', async () => {
    const { deps, active } = await onboardedProfile();
    const view = await statisticsView(deps, active, {
      range: { kind: 'thisYear' },
      currency: null,
      walletIds: [],
      categoryIds: [],
      unit: 'month',
    });
    expect(view.stats).toBeNull();
  });
});
