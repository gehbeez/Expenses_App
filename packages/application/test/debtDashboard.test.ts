// EP-057 (S21) through the real SQLite adapter: the Debt & Installment dashboard's figures, checked
// against the stored records, the ledger, S15, Home and the S03 lists its figures open.
import { describe, expect, it } from 'vitest';
import {
  FEES_CATEGORY_KEY,
  HELD_UNDATED_META,
  UNKNOWN_ENTRY_DATES_META,
  type CurrencyCode,
} from '@expense-planner/contracts';
import { cashFlow, flowTotals } from '@expense-planner/domain';
import {
  addLentCharge,
  buyInInstallments,
  cancelDebtForgiveness,
  chargeReturnEditor,
  commitmentsOf,
  createWallet,
  debtDashboard,
  debtDashboardPeriod,
  debtEditor,
  debtsView,
  forgiveDebt,
  paymentEditor,
  previewSchedule,
  rebateDebtCharge,
  recordPayment,
  returnEditor,
  saveChargeReturn,
  saveDebt,
  saveReturn,
  saveSchedule,
  scheduleEditor,
  transactionHistory,
  voidPayment,
  writeOffDebt,
  type DebtDashboard,
  type DebtDashboardRange,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf7000;
const key = () => uuid(n++);
const NOV = {
  occurredAt: '2026-11-05T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-05',
};
const ALL: DebtDashboardRange = { kind: 'allTime' };
const NOVEMBER: DebtDashboardRange = {
  kind: 'custom',
  period: { from: '2026-11-01', to: '2026-11-30' },
};
const DECEMBER: DebtDashboardRange = {
  kind: 'custom',
  period: { from: '2026-12-01', to: '2026-12-31' },
};

async function setup() {
  // Today is 5 January 2027, so November and December records are in the past.
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 1, '2027-01-05T09:00:00.000Z');
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '10000' },
    key(),
  );
  const categories = await active.session.categories.list();
  const shopping = categories.find((c) => c.seedKey === 'shopping')!;
  const fees = categories.find((c) => c.seedKey === FEES_CATEGORY_KEY)!;
  const income = categories.find((c) => c.kind === 'income')!;
  return { ...ctx, cash, shopping, fees, income };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

const view = async (ctx: Ctx, range: DebtDashboardRange, currency: CurrencyCode | null = 'SAR') =>
  (await debtDashboard(ctx.deps, ctx.active, { range, currency }))!;

/** A 1,200 SAR phone, 200 down, and a 60 SAR fee added to the debt, on 5 November. */
async function buyPhone(ctx: Ctx) {
  const purchaseId = key();
  const feeId = key();
  const debt = await buyInInstallments(
    ctx.deps,
    ctx.active,
    {
      transactionId: purchaseId,
      debtId: key(),
      walletId: ctx.cash.id,
      categoryId: ctx.shopping.id,
      amountMinor: 120000,
      note: 'Phone',
      priority: null,
      personId: null,
      counterpartyName: 'Tabby',
      dueDate: null,
      debtNote: null,
      downPayment: {
        settlementId: key(),
        movementId: key(),
        walletId: ctx.cash.id,
        amountMinor: 20000,
      },
      charges: [
        {
          chargeId: feeId,
          transactionId: key(),
          kind: 'administrative',
          amountMinor: 6000,
          addedToDebt: true,
          walletId: ctx.cash.id,
          categoryId: ctx.fees.id,
          note: null,
        },
      ],
      ...NOV,
    },
    key(),
  );
  return { debt, purchaseId, feeId };
}

async function pay(ctx: Ctx, debtId: string, form: Record<string, string>) {
  const editor = (await paymentEditor(ctx.deps, ctx.active, debtId))!;
  return recordPayment(
    ctx.deps,
    ctx.active,
    editor,
    { ...editor.initial, walletId: ctx.cash.id, ...form },
    key(),
  );
}

const current = async (ctx: Ctx, id: string) => (await ctx.active.session.debts.get(id))!;

/** The S03 list a drill-down opens, summed the way S03 day totals are. */
async function listed(ctx: Ctx, filter: DebtDashboard['drill']['expenses']) {
  const page = await transactionHistory(ctx.active, filter, null, Number.MAX_SAFE_INTEGER);
  return {
    count: page.items.length,
    flow: flowTotals(page.items, page.reporting).find((f) => f.currency === 'SAR'),
  };
}

/**
 * The cash figures reconcile with the ledger: the debt movements' class of the cash flow (EP-049)
 * equals money borrowed and received less money lent, down payments and principal repaid.
 */
async function expectLedger(ctx: Ctx, d: DebtDashboard) {
  const flow = cashFlow({
    entries: await ctx.active.session.wallets.entries(ctx.cash.id),
    walletIds: new Set([ctx.cash.id]),
    currency: 'SAR',
    period: d.query.period,
  });
  expect(flow.classes.capitalDebt).toBe(
    d.cash.borrowedMinor +
      d.cash.principalReceivedMinor -
      d.cash.lentMinor -
      d.cash.downPaymentsMinor -
      d.cash.principalRepaidMinor,
  );
}

/**
 * ADR-021 (INV-D9) over all time, with ADR-048: expenses recognized equal cash paid, less cash
 * refunded, plus what is still owed and what was forgiven, written off or discounted. Refunds off
 * what is owed and rebates lower both sides.
 */
function expectInvariant(d: DebtDashboard) {
  const p = d.payable!;
  const cashRefunded = d.expenses.backMinor - p.nonCash.refundedOffDebtMinor;
  expect(d.expenses.netMinor).toBe(
    d.cash.cashPaidMinor -
      cashRefunded +
      p.outstandingMinor +
      p.nonCash.forgivenMinor +
      p.nonCash.writtenOffMinor +
      p.nonCash.settlementDiscountMinor,
  );
}

describe('EP-057: a financed purchase on S21 (ADR-021)', () => {
  it('keeps expenses, cash paid and what is owed apart, and the invariant holds after each step', async () => {
    const ctx = await setup();
    const { debt, purchaseId, feeId } = await buyPhone(ctx);
    let d = await view(ctx, ALL);
    expect(d.expenses).toMatchObject({ grossMinor: 126000, backMinor: 0, netMinor: 126000 });
    expect(d.expenses.byKind.purchase.grossMinor).toBe(120000);
    expect(d.expenses.byKind.charge.grossMinor).toBe(6000);
    expect(d.cash).toMatchObject({ downPaymentsMinor: 20000, cashPaidMinor: 20000 });
    expect(d.payable).toMatchObject({ outstandingMinor: 106000, openCount: 1 });
    expect(d.receivable).toBeNull();
    expectInvariant(d);

    // A payment of 100 principal and 10 interest: interest is an expense and cash, principal cash only.
    const payment = await pay(ctx, debt.id, {
      amount: '100',
      interest: '10',
      localDateTime: '2026-11-10T12:00',
    });
    d = await view(ctx, ALL);
    expect(d.expenses.byKind.interest.grossMinor).toBe(1000);
    expect(d.cash).toMatchObject({
      downPaymentsMinor: 20000,
      principalRepaidMinor: 10000,
      interestPaidMinor: 1000,
      cashPaidMinor: 31000,
    });
    expect(d.payable?.outstandingMinor).toBe(96000);
    expectInvariant(d);

    // A rebate of 20 lowers the fee's expense and what is owed; no cash.
    await rebateDebtCharge(
      ctx.deps,
      ctx.active,
      await current(ctx, debt.id),
      feeId,
      2000,
      { occurredAt: '2026-11-20T09:00:00.000Z' },
      key(),
    );
    d = await view(ctx, ALL);
    expect(d.expenses.byKind.charge.grossMinor).toBe(4000);
    expect(d.payable?.nonCash.rebatedMinor).toBe(2000);
    expect(d.cash.cashPaidMinor).toBe(31000);
    expectInvariant(d);
    await expectLedger(ctx, d);

    // A Return in December: 50 to the wallet and 100 off what is owed (ADR-048).
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    await saveReturn(
      ctx.deps,
      ctx.active,
      editor,
      {
        ...editor.initial,
        walletId: ctx.cash.id,
        walletAmount: '50',
        debtAmount: '100',
        localDateTime: '2026-12-10T12:00',
      },
      key(),
    );
    d = await view(ctx, ALL);
    expect(d.expenses.backMinor).toBe(15000);
    expect(d.expenses.byKind.purchase.backMinor).toBe(15000);
    expect(d.payable?.nonCash.refundedOffDebtMinor).toBe(10000);
    expect(d.payable?.outstandingMinor).toBe(84000);
    expectInvariant(d);
    // Counted in the Return month only.
    expect((await view(ctx, NOVEMBER)).expenses.backMinor).toBe(0);
    expect((await view(ctx, DECEMBER)).expenses).toMatchObject({
      grossMinor: 0,
      backMinor: 15000,
      netMinor: -15000,
    });

    // Forgiveness: no cash, no expense, lower owed; cancelling it puts it back.
    const forgiven = await forgiveDebt(
      ctx.deps,
      ctx.active,
      await current(ctx, debt.id),
      30000,
      null,
      { occurredAt: '2026-12-12T09:00:00.000Z' },
      key(),
    );
    d = await view(ctx, ALL);
    expect(d.payable?.nonCash.forgivenMinor).toBe(30000);
    expect(d.payable?.outstandingMinor).toBe(54000);
    expect(d.expenses.netMinor).toBe(110000);
    expectInvariant(d);
    await cancelDebtForgiveness(
      ctx.deps,
      ctx.active,
      forgiven,
      forgiven.forgiveness![0]!.id,
      key(),
    );
    d = await view(ctx, ALL);
    expect(d.payable?.nonCash.forgivenMinor).toBe(0);
    expect(d.payable?.outstandingMinor).toBe(84000);
    expectInvariant(d);

    // A cancelled payment restores every figure, interest included.
    await voidPayment(ctx.deps, ctx.active, payment, key());
    d = await view(ctx, ALL);
    expect(d.cash).toMatchObject({ principalRepaidMinor: 0, interestPaidMinor: 0 });
    expect(d.expenses.byKind.interest.grossMinor).toBe(0);
    expect(d.payable?.outstandingMinor).toBe(94000);
    expectInvariant(d);
    await expectLedger(ctx, d);

    // A write-off closes what is owed; the debt leaves the open list.
    await writeOffDebt(ctx.deps, ctx.active, await current(ctx, debt.id), key(), 'Closed');
    d = await view(ctx, ALL);
    expect(d.payable).toMatchObject({ outstandingMinor: 0, openCount: 0, debts: [] });
    expect(d.payable?.nonCash.writtenOffMinor).toBe(94000);
    expect(d.anyClosed).toBe(true);
    expectInvariant(d);
  });

  it('each S03 drill-down lists exactly what its figure sums, refunds included', async () => {
    const ctx = await setup();
    const { debt, purchaseId } = await buyPhone(ctx);
    await pay(ctx, debt.id, { amount: '100', interest: '10', localDateTime: '2026-11-10T12:00' });
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    await saveReturn(
      ctx.deps,
      ctx.active,
      editor,
      {
        ...editor.initial,
        walletId: ctx.cash.id,
        walletAmount: '50',
        debtAmount: '',
        localDateTime: '2026-11-12T12:00',
      },
      key(),
    );
    // An ordinary expense is never debt-related.
    await ctx.active.session.transactions.record(
      {
        transactionId: key(),
        kind: 'expense',
        walletId: ctx.cash.id,
        categoryId: ctx.shopping.id,
        amountMinor: 5000,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...NOV,
      },
      key(),
    );
    const d = await view(ctx, NOVEMBER);
    expect(d.drill.expenses.debtRelated).toBe(true);
    const list = await listed(ctx, d.drill.expenses);
    // Purchase, fee, interest and the refund: four rows; the ordinary expense left out.
    expect(list.count).toBe(4);
    expect(list.flow?.expenseMinor).toBe(d.expenses.grossMinor);
    expect(list.flow?.refundsMinor).toBe(d.expenses.backMinor);
    expect(d.expenses).toMatchObject({ grossMinor: 127000, backMinor: 5000, netMinor: 122000 });
  });
});

describe('EP-057: loans, money lent and charge income', () => {
  async function loan(ctx: Ctx, direction: 'payable' | 'receivable', amount: string, due: string) {
    const editor = (await debtEditor(ctx.deps, ctx.active, { action: 'create' }))!;
    return saveDebt(
      ctx.deps,
      ctx.active,
      editor,
      {
        ...editor.initial,
        direction,
        counterpartyName: direction === 'payable' ? 'Bank' : 'Sara',
        amount,
        currency: 'SAR',
        walletId: ctx.cash.id,
        dueDate: due,
        localDateTime: '2026-11-02T10:00',
      },
      key(),
    );
  }

  it('money borrowed is its own inflow; lent, received and charge income stay apart', async () => {
    const ctx = await setup();
    await loan(ctx, 'payable', '500', '2027-03-01');
    const lent = await loan(ctx, 'receivable', '1000', '2026-12-01');
    const charged = await addLentCharge(
      ctx.deps,
      ctx.active,
      lent,
      { kind: 'latePayment', amountMinor: 3000, note: null },
      { occurredAt: '2026-11-06T09:00:00.000Z' },
      key(),
    );
    await pay(ctx, charged.id, {
      amount: '200',
      charge: '30',
      chargeCategoryId: ctx.income.id,
      localDateTime: '2026-11-08T12:00',
    });
    let d = await view(ctx, NOVEMBER);
    expect(d.cash).toMatchObject({
      borrowedMinor: 50000,
      cashPaidMinor: 0,
      lentMinor: 100000,
      principalReceivedMinor: 20000,
    });
    expect(d.income).toMatchObject({ grossMinor: 3000, backMinor: 0, netMinor: 3000 });
    expect(d.expenses.netMinor).toBe(0);
    expect(d.payable?.outstandingMinor).toBe(50000);
    expect(d.receivable?.outstandingMinor).toBe(80000);
    await expectLedger(ctx, d);
    // The income drill-down lists what the figure sums.
    const list = await listed(ctx, d.drill.income);
    expect(list.flow?.incomeMinor).toBe(3000);

    // A charge returned in December lowers December's charge income, below zero (EP-113).
    const returnEditor = (await chargeReturnEditor(
      ctx.deps,
      ctx.active,
      charged.id,
      charged.lentCharges![0]!.id,
    ))!;
    await saveChargeReturn(
      ctx.deps,
      ctx.active,
      returnEditor,
      {
        ...returnEditor.initial,
        walletId: ctx.cash.id,
        amount: '10',
        localDateTime: '2026-12-05T12:00',
      },
      key(),
    );
    d = await view(ctx, DECEMBER);
    expect(d.income).toMatchObject({ grossMinor: 0, backMinor: 1000, netMinor: -1000 });
    expect((await listed(ctx, d.drill.income)).flow?.incomeReturnsMinor).toBe(1000);
    // November is unchanged.
    expect((await view(ctx, NOVEMBER)).income.netMinor).toBe(3000);
  });

  it('what is owed matches S15 and Home; overdue and due soon come from the same rows as Home', async () => {
    const ctx = await setup();
    const loanDebt = await loan(ctx, 'payable', '1000', '2027-03-01');
    const lent = await loan(ctx, 'receivable', '400', '2026-12-20');
    // Ten monthly installments from 1 December with 10 interest each: 2 overdue, 1 due soon.
    const editor = (await scheduleEditor(ctx.deps, ctx.active, loanDebt.id))!;
    const items = previewSchedule(editor, {
      firstDueDate: '2026-12-01',
      count: 10,
      frequency: 'monthly',
      interestPerItemMinor: 1000,
    })!;
    await saveSchedule(ctx.deps, ctx.active, editor, {
      frequency: 'monthly',
      reason: 'created',
      items,
    });
    const d = await view(ctx, ALL);
    const s15 = await debtsView(ctx.active, ctx.deps.clock.now());
    for (const direction of ['payable', 'receivable'] as const) {
      const total = s15.totals.find((t) => t.direction === direction)!;
      expect(d[direction]).toMatchObject({
        outstandingMinor: total.outstandingMinor,
        openCount: total.count,
      });
    }
    expect(d.payable).toMatchObject({
      overdueMinor: 20000,
      overdueCount: 2,
      dueSoonMinor: 10000,
      dueSoonCount: 1,
      expectedInterestMinor: 1000,
    });
    // The single due date passed: the whole amount lent is overdue.
    expect(d.receivable).toMatchObject({ overdueMinor: 40000, overdueCount: 1, dueSoonCount: 0 });
    // Overdue first, then by date; Home's card lists the same debt rows within 7 days.
    expect(d.comingUp.map((r) => [r.date, r.overdue])).toEqual([
      ['2026-12-01', true],
      ['2026-12-20', true],
      ['2027-01-01', true],
      ['2027-02-01', false],
    ]);
    const home = (await commitmentsOf(ctx.deps, ctx.active)).rows.filter((r) => r.kind === 'debt');
    expect(home.map((r) => r.key)).toEqual(d.comingUp.filter((r) => r.overdue).map((r) => r.key));
    // The list: overdue first, then by next due date; progress counts cash paid only.
    expect(d.payable?.debts[0]).toMatchObject({
      counterparty: 'Bank',
      overdue: true,
      nextDue: '2026-12-01',
      paidMinor: 0,
      outstandingMinor: 100000,
    });
    expect(d.receivable?.debts[0]).toMatchObject({ overdue: true, nextDue: '2026-12-20' });
    // Nothing coming up ever counts as actual: the period figures stay at zero.
    expect(d.expenses.grossMinor).toBe(0);
    expect(d.cash.cashPaidMinor).toBe(0);
    expect(lent.direction).toBe('receivable');
  });

  it('forgiveness and write-off never count as paid in the progress figure', async () => {
    const ctx = await setup();
    const lent = await loan(ctx, 'receivable', '1000', '2027-06-01');
    await pay(ctx, lent.id, { amount: '300', localDateTime: '2026-11-08T12:00' });
    await forgiveDebt(
      ctx.deps,
      ctx.active,
      await current(ctx, lent.id),
      20000,
      null,
      { occurredAt: '2026-11-09T09:00:00.000Z' },
      key(),
    );
    const row = (await view(ctx, ALL)).receivable!.debts[0]!;
    expect(row).toMatchObject({ paidMinor: 30000, outstandingMinor: 50000 });
    expect((await view(ctx, ALL)).receivable?.nonCash.forgivenMinor).toBe(20000);
  });
});

describe('EP-057: periods, currencies and incomplete reports', () => {
  it('this month, last month, this year, all time and a custom range', () => {
    const today = '2027-01-05';
    expect(debtDashboardPeriod({ kind: 'thisMonth' }, today, null)).toEqual({
      from: '2027-01-01',
      to: '2027-01-31',
    });
    expect(debtDashboardPeriod({ kind: 'lastMonth' }, today, null)).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(debtDashboardPeriod({ kind: 'thisYear' }, today, null)).toEqual({
      from: '2027-01-01',
      to: '2027-12-31',
    });
    expect(debtDashboardPeriod({ kind: 'allTime' }, today, '2026-03-04')).toEqual({
      from: '2026-03-04',
      to: today,
    });
    expect(debtDashboardPeriod({ kind: 'allTime' }, today, '9999-12-31')).toEqual({
      from: today,
      to: today,
    });
    expect(
      debtDashboardPeriod(
        { kind: 'custom', period: { from: '2026-11-30', to: '2026-12-01' } },
        today,
        null,
      ),
    ).toEqual({ from: '2026-11-30', to: '2026-12-01' });
  });

  it('a period boundary keeps each record in its own month', async () => {
    const ctx = await setup();
    const { debt } = await buyPhone(ctx);
    await pay(ctx, debt.id, { amount: '100', localDateTime: '2026-11-30T23:30' });
    await pay(ctx, debt.id, { amount: '50', localDateTime: '2026-12-01T00:10' });
    expect((await view(ctx, NOVEMBER)).cash.principalRepaidMinor).toBe(10000);
    expect((await view(ctx, DECEMBER)).cash.principalRepaidMinor).toBe(5000);
    await expectLedger(ctx, await view(ctx, NOVEMBER));
    expect((await view(ctx, { kind: 'thisMonth' })).cash.principalRepaidMinor).toBe(0);
  });

  it('one currency at a time; never combined', async () => {
    const ctx = await setup();
    const usd = await createWallet(
      ctx.deps,
      ctx.active,
      { name: 'USD', type: 'bank', currency: 'USD', openingBalance: '100' },
      key(),
    );
    await buyPhone(ctx);
    const editor = (await debtEditor(ctx.deps, ctx.active, { action: 'create' }))!;
    await saveDebt(
      ctx.deps,
      ctx.active,
      editor,
      {
        ...editor.initial,
        direction: 'payable',
        counterpartyName: 'Friend',
        amount: '40',
        currency: 'USD',
        walletId: usd.id,
        localDateTime: '2026-11-02T10:00',
      },
      key(),
    );
    const sar = await view(ctx, ALL, null);
    expect(sar.currencies).toEqual(['SAR', 'USD']);
    expect(sar.query.currency).toBe('SAR');
    expect(sar.payable?.outstandingMinor).toBe(106000);
    expect(sar.cash.borrowedMinor).toBe(0);
    const dollars = await view(ctx, ALL, 'USD');
    expect(dollars.payable?.outstandingMinor).toBe(4000);
    expect(dollars.cash.borrowedMinor).toBe(4000);
    expect(dollars.expenses.grossMinor).toBe(0);
  });

  it('no debts: no dashboard', async () => {
    const ctx = await setup();
    expect(await debtDashboard(ctx.deps, ctx.active, { range: ALL, currency: null })).toBeNull();
  });

  it('says the period may be incomplete when a newer app wrote records in it', async () => {
    const ctx = await setup();
    await buyPhone(ctx);
    expect((await view(ctx, NOVEMBER)).unreadable).toBe(0);
    // Written as the sync engine writes it, under its own key (EP-114 found the report read
    // a "setting."-prefixed copy that nothing wrote).
    await ctx.store.transaction((tx) =>
      tx.setMeta(UNKNOWN_ENTRY_DATES_META, JSON.stringify(['2026-11-06'])),
    );
    expect((await view(ctx, NOVEMBER)).unreadable).toBe(1);
    expect((await view(ctx, DECEMBER)).unreadable).toBe(0);
    // ADR-051: a held wallet, category or budget leaves every period incomplete.
    await ctx.store.transaction((tx) => tx.setMeta(HELD_UNDATED_META, '1'));
    expect((await view(ctx, DECEMBER)).unreadable).toBe(1);
  });
});
