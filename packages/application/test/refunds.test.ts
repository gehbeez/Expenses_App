import { describe, expect, it } from 'vitest';
import {
  budgetMonth,
  categoryOverview,
  createWallet,
  dashboard,
  loadRefundLines,
  openBudgetEditor,
  openTransactionEditor,
  recordRefund,
  refundProblemOf,
  refundSummary,
  saveBudget,
  saveTransaction,
  statisticsView,
  updateCategory,
  voidRefund,
  walletDetail,
} from '../src/index.ts';
import { categoryName } from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf000;
const key = () => uuid(n++);

const when = (date: string) => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});

// ADR-025 through the real SQLite adapter: refunds reach every figure, and income never moves.
async function setup() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const wallet = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000' },
    key(),
  );
  const list = () => active.session.categories.list({ includeArchived: true });
  const seeded = async (seed: string) => {
    const found = (await list()).find((c) => c.seedKey === seed);
    if (!found) throw new Error(`no ${seed}`);
    return found;
  };
  const groceries = await seeded('groceries');
  const editor = await openTransactionEditor(deps, active, { action: 'create' });
  const ref = await saveTransaction(
    deps,
    active,
    editor,
    { ...editor.form, amount: '300', walletId: wallet.id, categoryId: groceries.id },
    key(),
  );
  const jacket = await active.session.transactions.get(ref.id);
  if (!jacket) throw new Error('no expense');
  const refund = (amountMinor: number, extra = {}) =>
    recordRefund(
      deps,
      active,
      {
        refundId: key(),
        walletId: wallet.id,
        amountMinor,
        originalTransactionId: jacket.id,
        categoryId: null,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...when(jacket.occurredLocalDate),
        ...extra,
      },
      key(),
    );
  const month = jacket.occurredLocalDate.slice(0, 7);
  const editorB = await openBudgetEditor(active, null);
  await saveBudget(deps, active, editorB, {
    name: 'Groceries',
    amount: '500',
    currency: 'SAR',
    categoryIds: [groceries.id],
  });
  const stats = () =>
    statisticsView(deps, active, {
      range: {
        kind: 'custom',
        period: { from: `${month}-01`, to: `${month}-28` },
      },
      currency: 'SAR',
      walletIds: [],
      categoryIds: [],
      unit: 'month',
    });
  const balance = async () => (await walletDetail(active, wallet.id)).balanceMinor;
  return { ...ctx, wallet, jacket, groceries, refund, month, stats, balance, seeded };
}

describe('refunds through the application (ADR-025)', () => {
  it('the catalog scenario: 100, then 50 back on a 300 expense', async () => {
    const { active, jacket, refund, month, stats, balance } = await setup();
    await refund(10000);
    await refund(5000);
    expect(await balance()).toBe(85000);
    const summary = await refundSummary(active, jacket);
    expect(summary).toMatchObject({ refundedMinor: 15000, refundableMinor: 15000 });
    expect(summary.refunds).toHaveLength(2);

    const { stats: s } = await stats();
    expect(s).toMatchObject({
      grossExpenseMinor: 30000,
      refundsMinor: 15000,
      expenseMinor: 15000,
      incomeMinor: 0,
    });
    const budget = await budgetMonth(active, month);
    expect(budget.cards[0]).toMatchObject({ spentMinor: 15000, remainingMinor: 35000 });
    expect(budget.totals[0]?.spentMinor).toBe(15000);
  });

  it('voiding restores every figure', async () => {
    const { deps, active, refund, month, stats, balance } = await setup();
    const before = (await stats()).stats;
    const made = await refund(10000);
    await voidRefund(deps, active, made, key());
    expect(await balance()).toBe(70000);
    expect((await stats()).stats).toEqual(before);
    expect((await budgetMonth(active, month)).cards[0]?.spentMinor).toBe(30000);
  });

  it('an excessive refund is rejected with a named problem, and changes nothing', async () => {
    const { refund, balance, stats } = await setup();
    const error = await refund(30001).catch((e: unknown) => e);
    expect(refundProblemOf(error)).toBe('overCap');
    expect(await balance()).toBe(70000);
    expect((await stats()).stats?.refundsMinor).toBe(0);
    expect(refundProblemOf(new Error('other'))).toBeNull();
  });

  it('a retry with the same key posts nothing', async () => {
    const { deps, active, wallet, jacket, balance } = await setup();
    const payload = {
      refundId: key(),
      walletId: wallet.id,
      amountMinor: 100,
      originalTransactionId: jacket.id,
      categoryId: null,
      appliedAmountMinor: null,
      rate: null,
      rateDate: null,
      note: null,
      ...when(jacket.occurredLocalDate),
    };
    const k = key();
    await recordRefund(deps, active, payload, k);
    await recordRefund(deps, active, payload, k);
    expect(await balance()).toBe(70100);
    expect(await active.session.refunds.list()).toHaveLength(1);
  });

  it('follows a category move, without double counting (ADR-020, ADR-036)', async () => {
    const { deps, active, refund, groceries, seeded, month, stats } = await setup();
    await refund(10000);
    const transport = await seeded('transport');
    await updateCategory(deps, active, groceries, {
      name: categoryName(groceries, 'en'),
      parentId: transport.id,
      icon: groceries.icon,
      color: groceries.color,
    });
    const { stats: s } = await stats();
    const group = s?.expense.find((c) => c.categoryId === transport.id);
    expect(group?.totalMinor).toBe(20000);
    expect(group?.subcategories).toEqual([{ categoryId: groceries.id, totalMinor: 20000 }]);
    expect(s?.expense).toHaveLength(1);
    const lines = await loadRefundLines(active);
    expect(lines[0]?.categoryId).toBe(groceries.id);
    const usage = (await budgetMonth(active, month)).cards[0];
    expect(usage?.spentMinor).toBe(20000);
    await expect(categoryOverview(active)).resolves.toBeTruthy();
  });

  it('reads an original from an earlier month, so a budget counts the refund', async () => {
    const { active, refund, jacket, month } = await setup();
    const year = Number(jacket.occurredLocalDate.slice(0, 4));
    const next = `${String(year + 1)}-01`;
    await refund(10000, when(`${next}-15`));
    const later = await budgetMonth(active, next);
    expect(later.cards[0]).toMatchObject({
      spentMinor: -10000,
      remainingMinor: 60000,
      utilizationBp: 0,
      status: 'onTrack',
    });
    expect((await budgetMonth(active, month)).cards[0]?.spentMinor).toBe(30000);
    const card = later.cards[0];
    expect(card?.breakdown ?? []).toEqual([]);
  });

  it('the dashboard reports gross, refunds and net, and a refund posts to the ledger once', async () => {
    const { deps, active, wallet, refund, jacket } = await setup();
    await refund(10000);
    const month = {
      from: `${jacket.occurredLocalDate.slice(0, 7)}-01`,
      to: jacket.occurredLocalDate,
    };
    const view = await dashboard(deps, active, { kind: 'custom', period: month }, 'SAR');
    expect(view.summary).toMatchObject({
      grossExpenseMinor: 30000,
      refundsMinor: 10000,
      expenseMinor: 20000,
      incomeMinor: 0,
    });
    expect(view.summary?.closingMinor).toBe(80000);
    const entries = await active.session.wallets.entries(wallet.id);
    expect(entries.filter((e) => e.entryType === 'REFUND')).toHaveLength(1);
  });
});
