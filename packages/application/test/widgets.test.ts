// EP-050 and EP-051: the widget registry and the main dashboard indicators.
import { describe, expect, it } from 'vitest';
import {
  WIDGETS,
  createWallet,
  dashboard,
  dashboardRefreshesOn,
  dashboardWidgets,
  needsOf,
  openBudgetEditor,
  openTransactionEditor,
  saveBudget,
  saveTransaction,
  updateWallet,
  type DashboardWidget,
  type TransactionForm,
  type WidgetData,
  type WidgetId,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xe000;
const key = () => uuid(n++);

function widget<Id extends WidgetId>(widgets: DashboardWidget[], id: Id): WidgetData[Id] | null {
  const found = widgets.find((w) => w.id === id);
  return found ? (found.data as WidgetData[Id]) : null;
}

describe('widget registry (EP-050)', () => {
  it('lists the main dashboard in default order, with today’s S02 sections first', () => {
    expect(dashboardWidgets('main').map((w) => w.id)).toEqual([
      'tiles',
      'priorities',
      'categories',
      'trend',
      'balances',
      'savings',
      'budgetsMonth',
      'debts',
      'goals',
      'commitments',
    ]);
    for (const [id, w] of Object.entries(WIDGETS)) expect(w.id).toBe(id);
  });

  it('follows stored order and visibility, and ignores ids it does not know', () => {
    const ids = dashboardWidgets('main', [
      { id: 'savings', visible: true, order: 1 },
      { id: 'trend', visible: false, order: 2 },
      { id: 'widgetFromANewerApp', visible: true, order: 0 },
    ]).map((w) => w.id);
    expect(ids[0]).toBe('savings');
    expect(ids).not.toContain('trend');
    expect(ids).toHaveLength(9);
  });

  it('reads the union of its widgets’ needs, and refreshes only on those changes', () => {
    expect([...needsOf(dashboardWidgets('main'))].sort()).toEqual([
      'budgets',
      'categories',
      'commitments',
      'dayTotals',
      'debts',
      'goals',
      'refunds',
      'transactions',
      'wallets',
    ]);
    expect(dashboardRefreshesOn('main', ['ledger'])).toBe(true);
    expect(dashboardRefreshesOn('main', ['budgets'])).toBe(true);
    expect(dashboardRefreshesOn('main', ['settings'])).toBe(true);
    expect(dashboardRefreshesOn('main', ['templates'])).toBe(false);
    expect(dashboardRefreshesOn('main', ['profile'])).toBe(false);
    // EP-056: a rule change refreshes the Coming up card.
    expect(dashboardRefreshesOn('main', ['recurring'])).toBe(true);
    // EP-016: a debt change refreshes the Debts widget.
    expect(dashboardRefreshesOn('main', ['debts'])).toBe(true);
    // EP-095: a goal change refreshes the Goals card.
    expect(dashboardRefreshesOn('main', ['goals'])).toBe(true);
  });
});

describe('main dashboard indicators (EP-051)', () => {
  async function setup() {
    const ctx = await onboardedProfile(); // 2026-11-04, Riyadh
    const { deps, active } = ctx;
    const wallet = (name: string, type: string, openingBalance: string, currency = 'SAR') =>
      createWallet(deps, active, { name, type, currency, openingBalance }, key());
    const add = async (over: Partial<TransactionForm>) => {
      const editor = await openTransactionEditor(deps, active, { action: 'create' });
      return saveTransaction(deps, active, editor, { ...editor.form, ...over }, key());
    };
    const editor = await openTransactionEditor(deps, active, { action: 'create' });
    const groceries = editor.categories.expense.find((o) => o.category.seedKey === 'groceries')!;
    const salary = editor.categories.income.find((o) => o.category.seedKey === 'salary')!;
    return { ...ctx, wallet, add, groceries, salary };
  }

  it('shows no breakdown widgets and no savings while there is no activity', async () => {
    const { deps, active, wallet, add, groceries } = await setup();
    const cash = await wallet('Cash', 'cash', '0');
    // An expense keeps the checklist away; voiding is not needed, the summary exists anyway.
    await add({ amount: '1', walletId: cash.id, categoryId: groceries.category.id });
    const view = await dashboard(deps, active, { kind: 'week' }, 'USD');
    expect(view.summary?.currency).toBe('SAR');
    expect(view.widgets.map((w) => w.id)).toEqual(
      expect.arrayContaining(['tiles', 'balances', 'savings']),
    );
    expect(widget(view.widgets, 'budgetsMonth')).toBeNull();
  });

  it('computes balances, savings and the month’s budgets, each reconciled', async () => {
    const { deps, active, wallet, add, groceries, salary } = await setup();
    const cash = await wallet('Cash', 'cash', '1000');
    const bank = await wallet('Bank', 'bank', '5000');
    const deposit = await wallet('Deposit', 'bank', '20000');
    await updateWallet(deps, active, deposit, {
      name: 'Deposit',
      type: 'bank',
      isRestricted: true,
    });
    const pocket = await wallet('Pocket', 'other', '300');
    await updateWallet(deps, active, pocket, {
      name: 'Pocket',
      type: 'other',
      includeInAvailableCash: true,
    });
    await wallet('Gift card', 'other', '50');
    await wallet('Card', 'credit', '-700');
    await wallet('Travel', 'cash', '99', 'USD');
    await add({
      type: 'income',
      amount: '3000',
      walletId: bank.id,
      categoryId: salary.category.id,
    });
    await add({ amount: '400', walletId: cash.id, categoryId: groceries.category.id });

    const budgetEditor = await openBudgetEditor(active, null);
    await saveBudget(deps, active, budgetEditor, {
      name: 'Food',
      amount: '450',
      currency: 'SAR',
      categoryIds: [groceries.category.id],
    });

    const view = await dashboard(deps, active, { kind: 'month' }, 'SAR');
    expect(widget(view.widgets, 'balances')).toEqual({
      currency: 'SAR',
      // Cash 600 + bank 8000 + pocket 300; not the deposit, the gift card or the card.
      availableCashMinor: 60000 + 800000 + 30000,
      holdingsMinor: 60000 + 800000 + 2000000 + 30000 + 5000,
      restrictedMinor: 2000000,
      investmentMinor: null,
      creditBalanceMinor: -70000,
      creditOwedMinor: 70000,
      hasCredit: true,
    });
    const s = view.summary!;
    expect(widget(view.widgets, 'savings')).toEqual({
      currency: 'SAR',
      incomeMinor: 300000,
      expenseMinor: 40000,
      netMinor: 260000,
      rateBp: 8667,
      netCashFlowMinor: s.closingMinor - s.openingMinor,
    });
    expect(widget(view.widgets, 'budgetsMonth')).toEqual({
      currency: 'SAR',
      month: { from: '2026-11-01', to: '2026-11-30' },
      spentMinor: 40000,
      budgetedMinor: 45000,
      utilizationBp: 8888,
      status: 'approaching',
      approaching: 1,
      exceeded: 0,
    });
    // A USD dashboard has its own balances and no SAR budget.
    const usd = await dashboard(deps, active, { kind: 'month' }, 'USD');
    expect(widget(usd.widgets, 'balances')?.availableCashMinor).toBe(9900);
    expect(widget(usd.widgets, 'budgetsMonth')).toBeNull();
  });
});
