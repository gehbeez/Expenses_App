// EP-113 (ADR-049) through the real SQLite adapter: returning a paid charge on money lent, checked
// on stored records, wallet balances, what is owed, every income figure, S03, export and import.
import { describe, expect, it } from 'vitest';
import type { Debt } from '@expense-planner/contracts';
import {
  addLentCharge,
  changeReportSetting,
  chargeReturnEditor,
  chargeReturnPreview,
  createWallet,
  dashboard,
  debtDetail,
  EMPTY_HISTORY_FILTER,
  exportRows,
  paymentEditor,
  planImport,
  readExportData,
  recordPayment,
  refundDetail,
  saveChargeReturn,
  statisticsView,
  transactionHistory,
  voidPayment,
  voidRefund,
  walletDetail,
  exportCsv,
  type ChargeReturnEditor,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf5000;
const key = () => uuid(n++);
const DAY = {
  occurredAt: '2026-11-05T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-05',
};

async function setup() {
  // A return may not be in the future (R13): the clock runs from January 2027.
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 1, '2027-01-05T09:00:00.000Z');
  const { deps, active } = ctx;
  const cash = await createWallet(
    deps,
    active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '10000' },
    key(),
  );
  const categories = await active.session.categories.list();
  const income = categories.filter((c) => c.kind === 'income');
  await changeReportSetting(deps, active, { includeBalanceExcluded: true });
  const balance = async () => (await walletDetail(active, cash.id)).balanceMinor;
  return { ...ctx, cash, income: income[0]!, otherIncome: income[1]!, balance };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** 1,000 SAR lent to Sara on 5 November, with a 30 SAR late fee on 6 November. */
async function lendWithCharge(ctx: Ctx) {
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
  const debt = await addLentCharge(
    ctx.deps,
    ctx.active,
    (await ctx.active.session.debts.get(debtId))!,
    { kind: 'latePayment', amountMinor: 3000, note: null },
    { occurredAt: '2026-11-06T09:00:00.000Z' },
    key(),
  );
  return debt;
}

async function pay(
  ctx: Ctx,
  debt: Debt,
  over: { amount: string; charge: string; at: string; categoryId?: string },
) {
  const editor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
  return recordPayment(
    ctx.deps,
    ctx.active,
    editor,
    {
      ...editor.initial,
      walletId: ctx.cash.id,
      amount: over.amount,
      charge: over.charge,
      chargeCategoryId: over.categoryId ?? ctx.income.id,
      localDateTime: over.at,
    },
    key(),
  );
}

const summary = async (ctx: Ctx, from: string, to: string) =>
  (await dashboard(ctx.deps, ctx.active, { kind: 'custom', period: { from, to } }, 'SAR')).summary!;

const owed = async (ctx: Ctx, debtId: string) =>
  (await debtDetail(ctx.active, debtId, ctx.deps.clock.now()))!.summary.outstandingMinor;

const form = (editor: ChargeReturnEditor, over: Partial<ChargeReturnEditor['initial']>) => ({
  ...editor.initial,
  ...over,
});

describe('EP-113: returning a paid charge on money lent (ADR-049)', () => {
  it('lowers net income in its own month only; cash leaves the wallet; what is owed is unchanged', async () => {
    const ctx = await setup();
    const debt = await lendWithCharge(ctx);
    await pay(ctx, debt, { amount: '400', charge: '30', at: '2026-11-20T12:00' });
    const afterPayment = await ctx.balance();
    const owedBefore = await owed(ctx, debt.id);
    const chargeId = debt.lentCharges![0]!.id;

    const editor = (await chargeReturnEditor(ctx.deps, ctx.active, debt.id, chargeId))!;
    expect([editor.paidMinor, editor.returnedMinor, editor.returnableMinor]).toEqual([
      3000, 0, 3000,
    ]);
    expect(editor.shares).toHaveLength(1);
    expect(editor.wallets.map((w) => w.id)).toEqual([ctx.cash.id]);
    const f = form(editor, {
      walletId: ctx.cash.id,
      amount: '20',
      localDateTime: '2026-12-10T12:00',
      note: 'Fee waived later',
    });
    const preview = chargeReturnPreview(editor, f);
    expect(preview).toMatchObject({ amountMinor: 2000, returnableAfterMinor: 1000 });
    expect(preview.overPaid).toBe(false);

    const saveKey = key();
    await saveChargeReturn(ctx.deps, ctx.active, editor, f, saveKey);
    // A retry with the same key and command posts nothing more (F3).
    await saveChargeReturn(ctx.deps, ctx.active, editor, f, saveKey);

    expect(await ctx.balance()).toBe(afterPayment - 2000);
    expect(await owed(ctx, debt.id)).toBe(owedBefore);
    const stored = await ctx.active.session.refunds.listAgainstDebt(debt.id);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      returnsIncome: true,
      chargeId,
      categoryId: null,
      originalTransactionId: null,
      amountMinor: 2000,
      schemaVersion: 3,
    });

    // The payment's month keeps its income; the return's month shows it on its own (R1, P5).
    const november = await summary(ctx, '2026-11-01', '2026-11-30');
    expect([november.grossIncomeMinor, november.incomeReturnsMinor, november.incomeMinor]).toEqual([
      3000, 0, 3000,
    ]);
    const december = await summary(ctx, '2026-12-01', '2026-12-31');
    // Net income may go below zero (P6).
    expect([december.grossIncomeMinor, december.incomeReturnsMinor, december.incomeMinor]).toEqual([
      0, 2000, -2000,
    ]);
    // Never an expense refund.
    expect([december.refundsMinor, december.expenseMinor]).toEqual([0, 0]);
    // The return counts under its payment's income category.
    expect(december.incomeCategories).toEqual([
      expect.objectContaining({ categoryId: ctx.income.id, totalMinor: -2000 }),
    ]);

    const stats = (
      await statisticsView(ctx.deps, ctx.active, {
        range: { kind: 'custom', period: { from: '2026-12-01', to: '2026-12-31' } },
        currency: 'SAR',
        walletIds: [],
        categoryIds: [],
        unit: 'day',
      })
    ).stats!;
    expect([stats.grossIncomeMinor, stats.incomeReturnsMinor, stats.incomeMinor]).toEqual([
      0, 2000, -2000,
    ]);

    // S03: its own type, under the income category, with its own day total.
    const page = await transactionHistory(ctx.active, {
      ...EMPTY_HISTORY_FILTER,
      types: ['incomeReturn'],
    });
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]!.record.type).toBe('refund');
    expect(page.rows[0]!.categoryName).toBe('Salary');
    const byCategory = await transactionHistory(ctx.active, {
      ...EMPTY_HISTORY_FILTER,
      categoryIds: [ctx.income.id],
    });
    expect(byCategory.rows.some((r) => r.ref.id === stored[0]!.id)).toBe(true);

    // S15 and the detail.
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.chargeReturns).toEqual([
      { chargeId, returnedMinor: 2000, returnableMinor: 1000 },
    ]);
    expect(detail.incomeReturns.map((r) => r.id)).toEqual([stored[0]!.id]);
    const refund = await refundDetail(ctx.active, stored[0]!.id);
    expect(refund.incomeReturn?.counterparty).toBe('Sara');
    expect(refund.incomeReturn?.parts).toHaveLength(1);

    // Voiding the return restores every figure; the debt stays as it was (R4).
    await voidRefund(ctx.deps, ctx.active, stored[0]!, key());
    expect(await ctx.balance()).toBe(afterPayment);
    expect(await owed(ctx, debt.id)).toBe(owedBefore);
    const restored = await summary(ctx, '2026-12-01', '2026-12-31');
    expect([restored.incomeReturnsMinor, restored.incomeMinor]).toEqual([0, 0]);
    const again = (await chargeReturnEditor(ctx.deps, ctx.active, debt.id, chargeId))!;
    expect(again.returnableMinor).toBe(3000);
  });

  it('is refused with nothing written: over what was paid, before the payment, in the future', async () => {
    const ctx = await setup();
    const debt = await lendWithCharge(ctx);
    await pay(ctx, debt, { amount: '', charge: '20', at: '2026-11-20T12:00' });
    const chargeId = debt.lentCharges![0]!.id;
    const editor = (await chargeReturnEditor(ctx.deps, ctx.active, debt.id, chargeId))!;
    expect(editor.returnableMinor).toBe(2000);
    const balance = await ctx.balance();
    const base = { walletId: ctx.cash.id, localDateTime: '2026-12-10T12:00' };

    await expect(
      saveChargeReturn(
        ctx.deps,
        ctx.active,
        editor,
        form(editor, { ...base, amount: '20.01' }),
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'overPaid' });
    await expect(
      saveChargeReturn(
        ctx.deps,
        ctx.active,
        editor,
        form(editor, { ...base, amount: '5', localDateTime: '2026-11-19T12:00' }),
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'beforePayment' });
    await expect(
      saveChargeReturn(
        ctx.deps,
        ctx.active,
        editor,
        form(editor, { ...base, amount: '5', localDateTime: '2027-02-01T12:00' }),
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'future' });
    await expect(
      saveChargeReturn(ctx.deps, ctx.active, editor, form(editor, { ...base, amount: '' }), key()),
    ).rejects.toMatchObject({ issue: 'amount' });

    expect(await ctx.balance()).toBe(balance);
    expect(await ctx.active.session.refunds.listAgainstDebt(debt.id)).toEqual([]);
  });

  it('several payments: each part entered and capped by what it paid (P1, P3); a returned payment cannot be cancelled (P2)', async () => {
    const ctx = await setup();
    const debt = await lendWithCharge(ctx);
    // P1: payments fill the charge in date order: A pays 10 of it, B the other 20.
    await pay(ctx, debt, { amount: '', charge: '10', at: '2026-11-10T12:00' });
    await pay(ctx, debt, {
      amount: '',
      charge: '20',
      at: '2026-11-20T12:00',
      categoryId: ctx.otherIncome.id,
    });
    const chargeId = debt.lentCharges![0]!.id;
    const editor = (await chargeReturnEditor(ctx.deps, ctx.active, debt.id, chargeId))!;
    // Newest payment first.
    expect(editor.shares.map((s) => s.paidMinor)).toEqual([2000, 1000]);
    const [b, a] = editor.shares;
    const base = { walletId: ctx.cash.id, localDateTime: '2026-12-10T12:00', amount: '25' };

    await expect(
      saveChargeReturn(
        ctx.deps,
        ctx.active,
        editor,
        form(editor, { ...base, parts: { [b!.paymentId]: '20', [a!.paymentId]: '4' } }),
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'parts' });
    await expect(
      saveChargeReturn(
        ctx.deps,
        ctx.active,
        editor,
        form(editor, { ...base, parts: { [b!.paymentId]: '14', [a!.paymentId]: '11' } }),
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'overPaid' });
    await saveChargeReturn(
      ctx.deps,
      ctx.active,
      editor,
      form(editor, { ...base, parts: { [b!.paymentId]: '15', [a!.paymentId]: '10' } }),
      key(),
    );

    // Each part counts under its own payment's income category.
    const december = await summary(ctx, '2026-12-01', '2026-12-31');
    expect(
      Object.fromEntries(december.incomeCategories.map((c) => [c.categoryId, c.totalMinor])),
    ).toEqual({ [ctx.income.id]: -1000, [ctx.otherIncome.id]: -1500 });

    // P2: payment A's whole share is returned; cancelling it would leave the return stranded.
    const payments = await ctx.active.session.debts.settlementsOf(debt.id);
    const paymentA = payments.find((p) => p.id === a!.paymentId)!;
    await expect(voidPayment(ctx.deps, ctx.active, paymentA, key())).rejects.toMatchObject({
      issue: 'chargeReturned',
    });
    expect(
      (await ctx.active.session.debts.settlementsOf(debt.id)).every((p) => p.status === 'posted'),
    ).toBe(true);
  });

  it('exports one row per return with its parts; import skips it by line (P8)', async () => {
    const ctx = await setup();
    const debt = await lendWithCharge(ctx);
    await pay(ctx, debt, { amount: '', charge: '30', at: '2026-11-20T12:00' });
    const chargeId = debt.lentCharges![0]!.id;
    const editor = (await chargeReturnEditor(ctx.deps, ctx.active, debt.id, chargeId))!;
    await saveChargeReturn(
      ctx.deps,
      ctx.active,
      editor,
      form(editor, { walletId: ctx.cash.id, amount: '12', localDateTime: '2026-12-10T12:00' }),
      key(),
    );
    const rows = exportRows(await readExportData(ctx.active), 'en').filter(
      (r) => r.type === 'income_return',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: '12.00',
      debt_id: debt.id,
      counterparty: 'Sara',
      return_parts: `${editor.shares[0]!.paymentId}=12.00`,
    });

    const file = await exportCsv(ctx.deps, ctx.active);
    const fresh = await onboardedProfile();
    const plan = await planImport(fresh.active, file.text);
    const line = plan.lines.find((l) => l.type === 'income_return')!;
    expect(line.outcome).toEqual({ kind: 'skipped', reason: 'incomeReturn' });
  });
});
