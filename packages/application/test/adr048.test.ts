// Batch 10 PR A (ADR-048, EP-104, EP-105) through the real SQLite adapter: the Return of a
// financed purchase, forgiveness and charges on money lent, checked on stored records, wallet
// balances, debt figures and reports, not only on what the use cases return.
import { describe, expect, it } from 'vitest';
import { FEES_CATEGORY_KEY } from '@expense-planner/contracts';
import {
  addLentCharge,
  buyInInstallments,
  cancelDebtForgiveness,
  changeReportSetting,
  createWallet,
  dashboard,
  entryDetail,
  DebtError,
  debtDetail,
  forgiveDebt,
  paymentEditor,
  recordPayment,
  ReturnError,
  returnEditor,
  returnPreview,
  saveReturn,
  voidLentCharge,
  voidPayment,
  waiveLentCharge,
  walletDetail,
  writeOffDebt,
  correctLentCharge,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf4000;
const key = () => uuid(n++);
const DAY = {
  occurredAt: '2026-11-05T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-05',
};
const DECEMBER = '2026-12-10T12:00';

async function setup() {
  const ctx = await onboardedProfile();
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
  // The setting ADR-021 overrides: a refund off what is owed still counts (ADR-048).
  await changeReportSetting(deps, active, { includeBalanceExcluded: false });
  const balance = async () => (await walletDetail(active, cash.id)).balanceMinor;
  return { ...ctx, cash, shopping, fees, income, balance };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** The plan's example: a 1,200 SAR phone, 200 down, a 60 SAR fee added to what is owed. */
async function buyPhone(ctx: Ctx) {
  const purchaseId = key();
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
      counterpartyName: 'Shop',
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
          chargeId: key(),
          transactionId: key(),
          kind: 'administrative',
          amountMinor: 6000,
          addedToDebt: true,
          walletId: ctx.cash.id,
          categoryId: ctx.fees.id,
          note: null,
        },
      ],
      ...DAY,
    },
    key(),
  );
  return { debt, purchaseId };
}

const month = async (ctx: Ctx, from: string, to: string) =>
  (await dashboard(ctx.deps, ctx.active, { kind: 'custom', period: { from, to } }, 'SAR')).summary;

const owed = async (ctx: Ctx, debtId: string) =>
  (await debtDetail(ctx.active, debtId, ctx.deps.clock.now()))!.summary.outstandingMinor;

describe('EP-104: the Return of a financed purchase (D1 to D4)', () => {
  it('the plan example: 200 to the wallet, 1,000 off what is owed, counted in the Return month', async () => {
    const ctx = await setup();
    const { debt, purchaseId } = await buyPhone(ctx);
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    expect(editor.owedMinor).toBe(106000);
    expect(editor.refundableMinor).toBe(120000);
    const form = {
      ...editor.initial,
      walletId: ctx.cash.id,
      walletAmount: '200',
      debtAmount: '1000',
      localDateTime: DECEMBER,
    };
    // The review step (D2): both parts, the expense reduced once, what is left owed.
    expect(returnPreview(editor, form, ctx.deps.clock.now())).toMatchObject({
      walletMinor: 20000,
      debtMinor: 100000,
      totalMinor: 120000,
      refundableAfterMinor: 0,
      owedAfterMinor: 6000,
      overCap: false,
      overOwed: false,
    });
    const before = await ctx.balance();
    const idempotencyKey = key();
    await saveReturn(ctx.deps, ctx.active, editor, form, idempotencyKey);
    // A repeated save replays: nothing is posted twice.
    await saveReturn(ctx.deps, ctx.active, editor, form, idempotencyKey);

    // Stored records: two refunds, one with cash, one off what is owed with no cash.
    const refunds = await ctx.active.session.refunds.listForOriginal(purchaseId);
    expect(refunds).toHaveLength(2);
    const [cashPart, debtPart] = [
      refunds.find((r) => r.againstDebtId === undefined)!,
      refunds.find((r) => r.againstDebtId === debt.id)!,
    ];
    expect(cashPart).toMatchObject({ amountMinor: 20000, affectsBalance: true, inReports: true });
    expect(debtPart).toMatchObject({ amountMinor: 100000, affectsBalance: false, inReports: true });
    expect(cashPart.returnGroupId).toBe(debtPart.returnGroupId);
    expect([cashPart.schemaVersion, debtPart.schemaVersion]).toEqual([2, 2]);
    // Each refund posts exactly one REFUND entry (ADR-025).
    const entries = await ctx.active.session.wallets.entries(ctx.cash.id);
    for (const r of refunds) {
      expect(entries.filter((e) => e.sourceId === r.id)).toHaveLength(1);
    }

    // Wallet: only the cash part. Debt: only the debt part.
    expect(await ctx.balance()).toBe(before + 20000);
    expect(await owed(ctx, debt.id)).toBe(6000);
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.financing).toMatchObject({ refundsOffDebtMinor: 100000, owedMinor: 6000 });
    expect(detail.refundsOffDebt).toHaveLength(1);
    expect((await ctx.active.session.debts.get(debt.id))!.schemaVersion).toBe(3);
    // S05 of the purchase lists both parts (PR B): nothing left to return.
    const s05 = await entryDetail(ctx.active, { type: 'transaction', id: purchaseId });
    const s05refunds = s05.type === 'transaction' ? s05.refunds : null;
    expect(s05refunds?.refundableMinor).toBe(0);
    expect(s05refunds?.refunds.map((r) => r.amountMinor).sort((x, y) => x - y)).toEqual([
      20000, 100000,
    ]);
    // A charge added to what is owed is lowered only by its rebate (EP-038, Q1): no refunds.
    const listed = await ctx.active.session.transactions.listByOccurred({});
    const added = listed.items.find(
      (r) => r.debtCharge !== undefined && r.financedByDebtId !== undefined,
    );
    expect(added).toBeDefined();
    const charge = await entryDetail(ctx.active, { type: 'transaction', id: added!.id });
    expect(charge.type === 'transaction' ? charge.refunds : 'other').toBeNull();

    // Reports: the purchase month is unchanged; the Return month shows gross, refunds, net.
    expect((await month(ctx, '2026-11-01', '2026-11-30'))?.expenseMinor).toBe(126000);
    expect(await month(ctx, '2026-12-01', '2026-12-31')).toMatchObject({
      grossExpenseMinor: 0,
      refundsMinor: 120000,
      expenseMinor: -120000,
      incomeMinor: 0,
    });
  });

  it('is refused whole with nothing written: over the price, over what is owed, nothing entered', async () => {
    const ctx = await setup();
    const { purchaseId } = await buyPhone(ctx);
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    const base = { ...editor.initial, walletId: ctx.cash.id, localDateTime: DECEMBER };
    const issue = async (form: typeof base) => {
      try {
        await saveReturn(ctx.deps, ctx.active, editor, form, key());
      } catch (error) {
        return (error as ReturnError).issue;
      }
      return 'saved';
    };
    expect(await issue({ ...base, walletAmount: '1100', debtAmount: '101' })).toBe('overCap');
    expect(await issue({ ...base, debtAmount: '1061' })).toBe('overOwed');
    expect(await issue(base)).toBe('nothingToReturn');
    expect(await ctx.active.session.refunds.listForOriginal(purchaseId)).toEqual([]);
  });

  it('a payment from elsewhere after the form opened sends the Return to review', async () => {
    const ctx = await setup();
    const { debt, purchaseId } = await buyPhone(ctx);
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    const pay = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    await recordPayment(
      ctx.deps,
      ctx.active,
      pay,
      { ...pay.initial, walletId: ctx.cash.id, amount: '100', localDateTime: '2026-11-20T12:00' },
      key(),
    );
    await expect(
      saveReturn(
        ctx.deps,
        ctx.active,
        editor,
        { ...editor.initial, walletId: ctx.cash.id, walletAmount: '50', localDateTime: DECEMBER },
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'conflict' });
    expect(await ctx.active.session.refunds.listForOriginal(purchaseId)).toEqual([]);
  });

  it('a backdated debt part never makes what is owed negative on a later date', async () => {
    const ctx = await setup();
    const { debt, purchaseId } = await buyPhone(ctx);
    const pay = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    await recordPayment(
      ctx.deps,
      ctx.active,
      pay,
      { ...pay.initial, walletId: ctx.cash.id, amount: '1000', localDateTime: '2026-11-20T12:00' },
      key(),
    );
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    // Dated before the payment: 1,060 was owed then, but only 60 is owed after it.
    const form = {
      ...editor.initial,
      debtAmount: '100',
      localDateTime: '2026-11-10T12:00',
    };
    expect(returnPreview(editor, form, ctx.deps.clock.now()).debtLimitMinor).toBe(6000);
    await expect(saveReturn(ctx.deps, ctx.active, editor, form, key())).rejects.toMatchObject({
      issue: 'overOwed',
    });
    await saveReturn(ctx.deps, ctx.active, editor, { ...form, debtAmount: '60' }, key());
    expect(await owed(ctx, debt.id)).toBe(0);
  });

  it('no debt part on a written-off debt; the wallet part still works', async () => {
    const ctx = await setup();
    const { debt, purchaseId } = await buyPhone(ctx);
    await writeOffDebt(ctx.deps, ctx.active, debt, key());
    const editor = (await returnEditor(ctx.deps, ctx.active, purchaseId))!;
    expect(editor.debtPartBlocked).toBe('writtenOff');
    const base = { ...editor.initial, walletId: ctx.cash.id, localDateTime: DECEMBER };
    await expect(
      saveReturn(ctx.deps, ctx.active, editor, { ...base, debtAmount: '10' }, key()),
    ).rejects.toMatchObject({ issue: 'writtenOff' });
    await saveReturn(ctx.deps, ctx.active, editor, { ...base, walletAmount: '10' }, key());
    expect(await ctx.active.session.refunds.listForOriginal(purchaseId)).toHaveLength(1);
  });
});

describe('EP-105: forgiveness (D5)', () => {
  it('lowers what is owed with no wallet effect and no income or expense; cancel keeps it', async () => {
    const ctx = await setup();
    const { debt } = await buyPhone(ctx);
    const balance = await ctx.balance();
    const report = await month(ctx, '2026-11-01', '2026-11-30');
    const forgiven = await forgiveDebt(
      ctx.deps,
      ctx.active,
      debt,
      30000,
      ' Loyalty ',
      { occurredAt: '2026-11-12T09:00:00.000Z' },
      key(),
    );
    expect(forgiven.forgiveness?.[0]).toMatchObject({ amountMinor: 30000, reason: 'Loyalty' });
    expect(await owed(ctx, debt.id)).toBe(76000);
    expect(await ctx.balance()).toBe(balance);
    expect(await month(ctx, '2026-11-01', '2026-11-30')).toEqual(report);
    const cancelled = await cancelDebtForgiveness(
      ctx.deps,
      ctx.active,
      forgiven,
      forgiven.forgiveness![0]!.id,
      key(),
    );
    expect(cancelled.forgiveness?.[0]?.cancelledAt).not.toBeNull();
    expect(await owed(ctx, debt.id)).toBe(106000);
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.forgiveness).toHaveLength(1);
  });

  it('a stale debt or more than is owed is refused', async () => {
    const ctx = await setup();
    const { debt } = await buyPhone(ctx);
    const when = { occurredAt: '2026-11-12T09:00:00.000Z' };
    await expect(
      forgiveDebt(ctx.deps, ctx.active, debt, 106001, null, when, key()),
    ).rejects.toBeInstanceOf(DebtError);
    await forgiveDebt(ctx.deps, ctx.active, debt, 1000, null, when, key());
    // `debt` is the record from before: its version no longer matches.
    await expect(
      forgiveDebt(ctx.deps, ctx.active, debt, 1000, null, when, key()),
    ).rejects.toMatchObject({ issue: 'conflict' });
    expect(await owed(ctx, debt.id)).toBe(105000);
  });
});

describe('EP-105: charges on money lent (D6, A1, A2)', () => {
  async function lend(ctx: Ctx) {
    const debtId = key();
    await ctx.active.session.debts.open(
      {
        debtId,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Sara',
        principalMinor: 100000,
        currency: 'SAR',
        cash: { walletId: ctx.cash.id, movementId: key() },
        dueDate: null,
        note: null,
        ...DAY,
      },
      key(),
    );
    return (await ctx.active.session.debts.get(debtId))!;
  }

  it('a charge adds no income; the payment form prefills it and counts it as income when paid', async () => {
    const ctx = await setup();
    let debt = await lend(ctx);
    const lentBalance = await ctx.balance();
    debt = await addLentCharge(
      ctx.deps,
      ctx.active,
      debt,
      { kind: 'latePayment', amountMinor: 3000, note: null },
      { occurredAt: '2026-11-06T09:00:00.000Z' },
      key(),
    );
    expect(await owed(ctx, debt.id)).toBe(103000);
    expect(await ctx.balance()).toBe(lentBalance);
    expect((await month(ctx, '2026-11-01', '2026-11-30'))?.incomeMinor ?? 0).toBe(0);

    const editor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    expect(editor.principalOwedMinor).toBe(100000);
    expect(editor.unpaidChargesMinor).toBe(3000);
    expect(editor.initial.charge).toBe('30.00');
    const form = {
      ...editor.initial,
      walletId: ctx.cash.id,
      amount: '400',
      localDateTime: '2026-11-20T12:00',
    };
    await expect(recordPayment(ctx.deps, ctx.active, editor, form, key())).rejects.toMatchObject({
      issue: 'chargeCategory',
    });
    await recordPayment(
      ctx.deps,
      ctx.active,
      editor,
      { ...form, chargeCategoryId: ctx.income.id },
      key(),
    );
    expect(await ctx.balance()).toBe(lentBalance + 43000);
    expect(await owed(ctx, debt.id)).toBe(60000);
    expect((await month(ctx, '2026-11-01', '2026-11-30'))?.incomeMinor).toBe(3000);
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.lentCharges.map((c) => [c.amountMinor, c.paidMinor])).toEqual([[3000, 3000]]);
    expect(detail.settlements[0]?.outstandingAfterMinor).toBe(60000);

    // Voiding the payment reverses its charge income and its movement together.
    const paid = (await ctx.active.session.debts.settlementsOf(debt.id))[0]!;
    await voidPayment(ctx.deps, ctx.active, paid, key());
    expect((await month(ctx, '2026-11-01', '2026-11-30'))?.incomeMinor ?? 0).toBe(0);
    expect(await ctx.balance()).toBe(lentBalance);
    expect(await owed(ctx, debt.id)).toBe(103000);
  });

  it('a payment of the charge alone has no movement; extra needs the charges paid with it', async () => {
    const ctx = await setup();
    let debt = await lend(ctx);
    debt = await addLentCharge(
      ctx.deps,
      ctx.active,
      debt,
      { kind: 'latePayment', amountMinor: 3000, note: null },
      { occurredAt: '2026-11-06T09:00:00.000Z' },
      key(),
    );
    const editor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    const base = {
      ...editor.initial,
      walletId: ctx.cash.id,
      chargeCategoryId: ctx.income.id,
      localDateTime: '2026-11-20T12:00',
    };
    await expect(
      recordPayment(
        ctx.deps,
        ctx.active,
        editor,
        { ...base, amount: '1100', charge: '10', excessAsNewDebt: true },
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'lentChargesUnpaid' });
    await expect(
      recordPayment(ctx.deps, ctx.active, editor, { ...base, amount: '', charge: '31' }, key()),
    ).rejects.toMatchObject({ issue: 'chargeOverpayment' });
    const fee = await recordPayment(
      ctx.deps,
      ctx.active,
      editor,
      { ...base, amount: '', charge: '30' },
      key(),
    );
    expect(fee).toMatchObject({ principalMinor: 0, movementId: null, chargeMinor: 3000 });
    expect(fee.schemaVersion).toBe(2);
    expect(await owed(ctx, debt.id)).toBe(100000);
  });

  it('waive (no income), cancel only while unpaid, correction not below what is paid', async () => {
    const ctx = await setup();
    let debt = await lend(ctx);
    debt = await addLentCharge(
      ctx.deps,
      ctx.active,
      debt,
      { kind: 'latePayment', amountMinor: 3000, note: null },
      { occurredAt: '2026-11-06T09:00:00.000Z' },
      key(),
    );
    const chargeId = debt.lentCharges![0]!.id;
    debt = await waiveLentCharge(
      ctx.deps,
      ctx.active,
      debt,
      chargeId,
      1000,
      { occurredAt: '2026-11-07T09:00:00.000Z' },
      key(),
    );
    expect(await owed(ctx, debt.id)).toBe(102000);
    expect((await month(ctx, '2026-11-01', '2026-11-30'))?.incomeMinor ?? 0).toBe(0);
    const editor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    await recordPayment(
      ctx.deps,
      ctx.active,
      editor,
      {
        ...editor.initial,
        walletId: ctx.cash.id,
        amount: '',
        charge: '5',
        chargeCategoryId: ctx.income.id,
        localDateTime: '2026-11-20T12:00',
      },
      key(),
    );
    debt = (await ctx.active.session.debts.get(debt.id))!;
    await expect(voidLentCharge(ctx.deps, ctx.active, debt, chargeId, key())).rejects.toMatchObject(
      { issue: 'chargePaid' },
    );
    await expect(
      correctLentCharge(
        ctx.deps,
        ctx.active,
        debt,
        chargeId,
        1400,
        { occurredAt: '2026-11-06T09:00:00.000Z' },
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'belowPaid' });
    debt = await correctLentCharge(
      ctx.deps,
      ctx.active,
      debt,
      chargeId,
      2000,
      { occurredAt: '2026-11-06T09:00:00.000Z' },
      key(),
    );
    expect(await owed(ctx, debt.id)).toBe(100000 + 2000 - 1000 - 500);
  });
});

describe('ADR-048 (D4): interest given back', () => {
  it('a payment whose interest has an active refund cannot be cancelled (defect on main)', async () => {
    const ctx = await setup();
    const { debt } = await buyPhone(ctx);
    const editor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    const payment = await recordPayment(
      ctx.deps,
      ctx.active,
      editor,
      {
        ...editor.initial,
        walletId: ctx.cash.id,
        amount: '100',
        interest: '10',
        localDateTime: '2026-11-10T12:00',
      },
      key(),
    );
    await ctx.active.session.refunds.record(
      {
        refundId: key(),
        walletId: ctx.cash.id,
        amountMinor: 500,
        originalTransactionId: payment.interestTransactionId!,
        categoryId: null,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...DAY,
        occurredAt: '2026-11-11T09:00:00.000Z',
        occurredLocalDate: '2026-11-11',
      },
      key(),
    );
    await expect(voidPayment(ctx.deps, ctx.active, payment, key())).rejects.toMatchObject({
      issue: 'refunded',
    });
    const stored = await ctx.active.session.debts.getSettlement(payment.id);
    expect(stored?.status).toBe('posted');
  });
});
