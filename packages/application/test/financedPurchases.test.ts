// EP-038 PR A through the real SQLite adapter: financed purchases in reports, budgets, wallets,
// payments, review checks, retries, CSV and backups (plan sections 3, 4, 9 and 15).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FEES_CATEGORY_KEY, KNOWN_SCHEMA_VERSIONS } from '@expense-planner/contracts';
import {
  addChargeToDebt,
  budgetMonth,
  buyInInstallments,
  bytesSource,
  changeReportSetting,
  correctPurchasePrice,
  createBackup,
  createWallet,
  dashboard,
  DebtError,
  debtDetail,
  earlySettlementEditor,
  earlySettlementPreview,
  exportRows,
  openBackup,
  paymentEditor,
  readExportData,
  rebateDebtCharge,
  recordPayment,
  refundLinkOptions,
  reopenDebt,
  saveBudget,
  settleDebtEarly,
  walletDetail,
  writeOffDebt,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf3000;
const key = () => uuid(n++);
const DAY = {
  occurredAt: '2026-11-05T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-05',
};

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
  // The setting ADR-021 overrides: balance-excluded entries left out of reports.
  await changeReportSetting(deps, active, { includeBalanceExcluded: false });
  const balance = async () => (await walletDetail(active, cash.id)).balanceMinor;
  return { ...ctx, cash, shopping, fees, balance };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** A 1,200 SAR phone, 200 down, and a 60 SAR fee added to the debt (plan, section 3). */
async function buyPhone(ctx: Ctx, extra: { feeAdded?: boolean } = {}) {
  const purchaseId = key();
  const debtId = key();
  const feeId = key();
  const debt = await buyInInstallments(
    ctx.deps,
    ctx.active,
    {
      transactionId: purchaseId,
      debtId,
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
          addedToDebt: extra.feeAdded ?? true,
          walletId: ctx.cash.id,
          categoryId: ctx.fees.id,
          note: null,
        },
      ],
      ...DAY,
    },
    key(),
  );
  return { debt, purchaseId, feeId };
}

const november = async (ctx: Ctx) =>
  (
    await dashboard(
      ctx.deps,
      ctx.active,
      { kind: 'custom', period: { from: '2026-11-01', to: '2026-11-30' } },
      'SAR',
    )
  ).summary;

describe('a financed purchase in every figure (plan, section 4)', () => {
  it('expenses and the budget take the price once, in the purchase month; wallets only cash', async () => {
    const ctx = await setup();
    await saveBudget(
      ctx.deps,
      ctx.active,
      { budget: null },
      { name: 'Shopping', amount: '500', currency: 'SAR', categoryIds: [ctx.shopping.id] },
    );
    await buyPhone(ctx);
    // Price and the added fee are expenses although they move no wallet and the setting
    // leaves balance-excluded entries out (ADR-021).
    expect((await november(ctx))?.expenseMinor).toBe(126000);
    expect(await ctx.balance()).toBe(1000000 - 20000);
    const budget = (await budgetMonth(ctx.active, '2026-11')).cards[0]!;
    expect(budget.spentMinor).toBe(120000);
    expect(budget.remainingMinor).toBe(50000 - 120000);
    // December: nothing recognized again.
    const december = await dashboard(
      ctx.deps,
      ctx.active,
      { kind: 'custom', period: { from: '2026-12-01', to: '2026-12-31' } },
      'SAR',
    );
    expect(december.summary?.expenseMinor ?? 0).toBe(0);
  });

  it('S15 shows the breakdown, and the purchase cannot be refund-linked', async () => {
    const ctx = await setup();
    const { debt, purchaseId } = await buyPhone(ctx);
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.purchase?.id).toBe(purchaseId);
    expect(detail.canVoid).toBe(false);
    expect(detail.financing).toMatchObject({
      originalPriceMinor: 120000,
      downPaymentMinor: 20000,
      originalFinancedMinor: 100000,
      chargesAddedMinor: 6000,
      originalObligationMinor: 106000,
      owedMinor: 106000,
    });
    expect(detail.summary.outstandingMinor).toBe(106000);
    const unlinked = await ctx.active.session.refunds.record(
      {
        refundId: key(),
        walletId: ctx.cash.id,
        amountMinor: 100,
        originalTransactionId: null,
        categoryId: ctx.shopping.id,
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        note: null,
        ...DAY,
        occurredAt: '2026-11-06T09:00:00.000Z',
        occurredLocalDate: '2026-11-06',
      },
      key(),
    );
    const options = await refundLinkOptions(ctx.active, unlinked);
    expect(options.some((o) => o.transaction.id === purchaseId)).toBe(false);
  });
});

describe('payments, charges and review checks', () => {
  it('a payment carries what the device saw; a change from elsewhere sends it to review', async () => {
    const ctx = await setup();
    const { debt } = await buyPhone(ctx);
    const editor = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    const stale = (await paymentEditor(ctx.deps, ctx.active, debt.id))!;
    await recordPayment(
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
    expect(await ctx.balance()).toBe(1000000 - 20000 - 11000);
    expect((await november(ctx))?.expenseMinor).toBe(127000);
    // A late fee added meanwhile (as from another device) changes what is owed.
    const fresh = (await ctx.active.session.debts.get(debt.id))!;
    await addChargeToDebt(
      ctx.deps,
      ctx.active,
      fresh,
      {
        chargeId: key(),
        transactionId: key(),
        kind: 'latePayment',
        amountMinor: 2500,
        addedToDebt: true,
        walletId: ctx.cash.id,
        categoryId: ctx.fees.id,
        note: null,
      },
      { occurredAt: '2026-11-20T09:00:00.000Z' },
      key(),
    );
    const refused = recordPayment(
      ctx.deps,
      ctx.active,
      stale,
      { ...stale.initial, walletId: ctx.cash.id, amount: '100', localDateTime: '2026-11-21T12:00' },
      key(),
    );
    await expect(refused).rejects.toMatchObject({ issue: 'conflict' });
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.summary.outstandingMinor).toBe(106000 - 10000 + 2500);
    expect(
      detail.settlements.find((r) => r.settlement.principalMinor === 10000)?.outstandingAfterMinor,
    ).toBe(96000);
  });

  it('correction, rebate and early settlement apply once when retried with their key', async () => {
    const ctx = await setup();
    const { debt, purchaseId, feeId } = await buyPhone(ctx);
    const purchase = (await ctx.active.session.transactions.get(purchaseId))!;
    const correctKey = key();
    await correctPurchasePrice(ctx.deps, ctx.active, purchase, 110000, correctKey);
    await correctPurchasePrice(ctx.deps, ctx.active, purchase, 110000, correctKey);
    let current = (await ctx.active.session.debts.get(debt.id))!;
    expect(current.principalCorrections).toHaveLength(1);
    expect((await november(ctx))?.expenseMinor).toBe(116000);

    const rebateKey = key();
    const when = { occurredAt: '2026-11-25T09:00:00.000Z' };
    await rebateDebtCharge(ctx.deps, ctx.active, current, feeId, 2000, when, rebateKey);
    await rebateDebtCharge(ctx.deps, ctx.active, current, feeId, 2000, when, rebateKey);
    current = (await ctx.active.session.debts.get(debt.id))!;
    expect(current.charges?.[0]?.rebates).toHaveLength(1);
    // The rebate lowers the fee's expense in the fee's own month (Q1).
    expect((await november(ctx))?.expenseMinor).toBe(114000);

    const owed = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!.summary
      .outstandingMinor;
    expect(owed).toBe(110000 - 20000 + 4000);
    const preview = earlySettlementPreview(owed, [4000], 1000, 500);
    expect(preview).toMatchObject({ finalPaymentMinor: 89000, walletChangeMinor: 89500 });
    const settleEditor = (await earlySettlementEditor(ctx.active, debt.id))!;
    const settleKey = key();
    const input = {
      walletId: ctx.cash.id,
      rebates: [{ chargeId: feeId, amountMinor: 4000 }],
      discount: { amountMinor: 1000, reason: 'Paid early' },
      fee: { amountMinor: 500, categoryId: ctx.fees.id },
      note: null,
      occurredAt: '2026-11-28T09:00:00.000Z',
    };
    await settleDebtEarly(ctx.deps, ctx.active, settleEditor, input, settleKey);
    await settleDebtEarly(ctx.deps, ctx.active, settleEditor, input, settleKey);
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.summary.outstandingMinor).toBe(0);
    expect(detail.summary.status).toBe('settled');
    expect(detail.settlements.filter((r) => r.settlement.status === 'posted')).toHaveLength(2);
    expect(await ctx.balance()).toBe(1000000 - 20000 - 89500);
    // Price 1,100 + fee 0 after rebates + settlement fee 5 = cash 200 + 895 + discount 10.
    expect((await november(ctx))?.expenseMinor).toBe(110500);
  });

  it('write-off with a reason, reopen, and the history kept', async () => {
    const ctx = await setup();
    const { debt } = await buyPhone(ctx, { feeAdded: false });
    const written = await writeOffDebt(ctx.deps, ctx.active, debt, key(), 'Shop closed');
    expect(written.writeOff).toMatchObject({ reason: 'Shop closed', kind: 'writeOff' });
    const reopened = await reopenDebt(ctx.deps, ctx.active, written, key());
    const detail = (await debtDetail(ctx.active, reopened.id, ctx.deps.clock.now()))!;
    expect(detail.pastWriteOffs).toHaveLength(1);
    expect(detail.summary.outstandingMinor).toBe(100000);
    await expect(
      writeOffDebt(ctx.deps, ctx.active, reopened, key(), 'x'.repeat(201)),
    ).rejects.toBeInstanceOf(DebtError);
  });
});

describe('exports and backups', () => {
  it('CSV names the debt on the purchase and its charge rows', async () => {
    const ctx = await setup();
    const { debt, purchaseId } = await buyPhone(ctx);
    const rows = exportRows(await readExportData(ctx.active), 'en');
    const purchase = rows.find((r) => r.id === purchaseId)!;
    expect(purchase).toMatchObject({
      debt_id: debt.id,
      counterparty: 'Tabby',
      excluded_from_balance: 'yes',
    });
    expect(rows.filter((r) => r.debt_id === debt.id && r.type === 'expense')).toHaveLength(2);
  });

  it('a backup holds the new schema versions, so an older app refuses it from the header', async () => {
    const ctx = await setup();
    await buyPhone(ctx);
    const crypto = {
      randomBytes: (k: number) => new Uint8Array(randomBytes(k)),
      iterations: 10_000,
    };
    const file = bytesSource(
      (await createBackup(ctx.deps, ctx.active, 'correct horse 10', crypto)).parts,
    );
    const firstLine = new TextDecoder().decode(await file.read(0, 4096)).split('\n')[0]!;
    const header = JSON.parse(firstLine) as { tableVersions: Record<string, number> };
    // ADR-048 raised debts to 3 (Batch 10); the header always carries this app's versions.
    expect(header.tableVersions).toMatchObject({ transactions: 4, debts: 4 });
    expect((await openBackup(file, 'correct horse 10')).snapshot).toBeDefined();
    expect(KNOWN_SCHEMA_VERSIONS).toMatchObject({ transactions: 4, debts: 4 });
  });
});
