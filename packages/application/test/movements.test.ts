import { HistoryFilterSchema, MOVEMENT_PURPOSES } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  budgetMonth,
  createWallet,
  dashboard,
  openBudgetEditor,
  openTransactionEditor,
  saveBudget,
  saveTransaction,
  statisticsView,
  transactionHistory,
  walletDetail,
  walletOverview,
  type StatisticsQuery,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x7000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile(); // 2026-11-04 09:00 UTC, Riyadh
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries');
  const salary = editor.categories.income[0];
  if (!groceries || !salary) throw new Error('default categories missing');
  await saveTransaction(
    deps,
    active,
    editor,
    { ...editor.form, amount: '50', walletId: cash.id, categoryId: groceries.category.id },
    key(),
  );
  const income = await openTransactionEditor(deps, active, { action: 'create' });
  await saveTransaction(
    deps,
    active,
    income,
    {
      ...income.form,
      type: 'income',
      amount: '200',
      walletId: cash.id,
      categoryId: salary.category.id,
    },
    key(),
  );
  const budget = await openBudgetEditor(active, null);
  await saveBudget(deps, active, budget, {
    ...budget.form,
    name: 'Food',
    amount: '100',
    categoryIds: [groceries.category.id],
  });
  const query: StatisticsQuery = {
    range: { kind: 'thisMonth' },
    currency: 'SAR',
    walletIds: [],
    categoryIds: [],
    unit: 'day',
  };
  /** Every figure that must never move, from S02, S03, S08 and S10. */
  const reports = async () => {
    const summary = (await dashboard(deps, active, { kind: 'month' }, null)).summary;
    if (!summary) throw new Error('no summary');
    const flows = {
      incomeMinor: summary.incomeMinor,
      expenseMinor: summary.expenseMinor,
      priorities: summary.priorities,
      expenseCategories: summary.expenseCategories,
      buckets: summary.buckets,
    };
    return {
      flows,
      budgets: await budgetMonth(active, '2026-11'),
      statistics: (await statisticsView(deps, active, query)).stats,
      history: await transactionHistory(active, HistoryFilterSchema.parse({}), null),
    };
  };
  return { ...ctx, cash, reports };
}

const when = {
  occurredAt: '2026-11-04T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-04',
};

describe('capital movements never reach reports (ADR-019, EP-035)', () => {
  it('keeps S02, S03, S08 and S10 the same through record, revise, void and retry', async () => {
    const { active, cash, reports } = await setup();
    const before = await reports();
    const closingBefore = (await walletDetail(active, cash.id)).balanceMinor;

    for (const [i, purpose] of MOVEMENT_PURPOSES.entries()) {
      const input = {
        movementId: uuid(0x7f00 + i),
        walletId: cash.id,
        purpose,
        amountMinor: 1000 + i,
        subject: null,
        note: null,
        ...when,
      };
      const first = key();
      await active.session.movements.record(input, first);
      await active.session.movements.record(input, first);
      expect(await reports()).toEqual(before);
      await active.session.movements.revise({ ...input, amountMinor: 500 + i }, 0, key());
      expect(await reports()).toEqual(before);
      await active.session.movements.void(input.movementId, 1, key());
      expect(await reports()).toEqual(before);
    }
    expect((await walletDetail(active, cash.id)).balanceMinor).toBe(closingBefore);
  });

  it('moves the wallet, S06 totals and S02 closing balance by the amount', async () => {
    const { deps, active, cash } = await setup();
    const before = await dashboard(deps, active, { kind: 'month' }, null);
    await active.session.movements.record(
      {
        movementId: uuid(0x7e00),
        walletId: cash.id,
        purpose: 'ASSET_BUY',
        amountMinor: 30000,
        subject: null,
        note: null,
        ...when,
      },
      key(),
    );
    const detail = await walletDetail(active, cash.id);
    expect(detail.balanceMinor).toBe(85000);
    expect(detail.inUse).toBe(true);
    expect(detail.history.find((h) => h.kind === 'assetBuy')?.link).toBeNull();
    const overview = await walletOverview(active);
    expect(overview.totals).toEqual([
      {
        currency: 'SAR',
        totalMinor: 85000,
        owedMinor: null,
        availableCashMinor: 85000,
        investmentMinor: null,
      },
    ]);
    const after = await dashboard(deps, active, { kind: 'month' }, null);
    expect(after.summary?.closingMinor).toBe((before.summary?.closingMinor ?? 0) - 30000);
    expect(after.summary?.incomeMinor).toBe(before.summary?.incomeMinor);
    expect(after.summary?.expenseMinor).toBe(before.summary?.expenseMinor);
  });
});
