// EP-038 PR C: the forms behind the installment screens, through the real SQLite adapter.
import { describe, expect, it } from 'vitest';
import {
  assetDetail,
  correctFinancedAssetPrice,
  chargeEditor,
  createWallet,
  dashboard,
  debtDetail,
  earlySettlementFormPreview,
  earlySettlementScreen,
  installmentPurchaseEditor,
  installmentPurchasePreview,
  rebatableCharges,
  saveCharge,
  saveEarlySettlement,
  saveInstallmentPurchase,
  walletDetail,
  type InstallmentPurchaseForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xf7000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile();
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '5000' },
    key(),
  );
  const shopping = (await ctx.active.session.categories.list()).find(
    (c) => c.seedKey === 'shopping',
  )!;
  const balance = async () => (await walletDetail(ctx.active, cash.id)).balanceMinor;
  return { ...ctx, cash, shopping, balance };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function phoneForm(ctx: Ctx) {
  const editor = await installmentPurchaseEditor(ctx.deps, ctx.active, { amount: '1200' });
  const form: InstallmentPurchaseForm = {
    ...editor.initial,
    description: 'Phone',
    categoryId: ctx.shopping.id,
    walletId: ctx.cash.id,
    localDateTime: '2026-11-04T12:00',
    counterpartyName: 'Tabby',
    downPayment: '200',
    charges: [
      {
        kind: 'administrative',
        amount: '60',
        addedToDebt: true,
        categoryId: editor.feesCategoryId,
      },
    ],
    count: '4',
    frequency: 'monthly',
    firstDueDate: '2026-12-04',
    interestPerInstallment: '10',
  };
  return { editor, form };
}

describe('the installment purchase form (plan, section 2 item 1)', () => {
  it('previews the figures of section 3, then saves the purchase with its schedule', async () => {
    const ctx = await setup();
    const { editor, form } = await phoneForm(ctx);
    expect(editor.initial.amount).toBe('1200');
    const preview = installmentPurchasePreview(editor, form);
    expect(preview).toMatchObject({
      priceMinor: 120000,
      downPaymentMinor: 20000,
      financedMinor: 100000,
      chargesAddedMinor: 6000,
      obligationMinor: 106000,
      expectedInterestMinor: 4000,
      paidTodayMinor: 20000,
    });
    expect(preview.items?.map((i) => i.expectedPrincipalMinor)).toEqual([
      26500, 26500, 26500, 26500,
    ]);
    const saveKey = key();
    const debt = await saveInstallmentPurchase(ctx.deps, ctx.active, editor, form, saveKey);
    // A retry with the same key writes nothing more.
    await saveInstallmentPurchase(ctx.deps, ctx.active, editor, form, saveKey);
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.summary.outstandingMinor).toBe(106000);
    expect(detail.schedule?.versions).toHaveLength(1);
    expect(detail.schedule?.rows).toHaveLength(4);
    expect(await ctx.balance()).toBe(500000 - 20000);
    const november = await dashboard(
      ctx.deps,
      ctx.active,
      { kind: 'custom', period: { from: '2026-11-01', to: '2026-11-30' } },
      'SAR',
    );
    expect(november.summary?.expenseMinor).toBe(126000);
  });

  it('refuses a down payment of the whole price, a missing name and an early first date', async () => {
    const ctx = await setup();
    const { editor, form } = await phoneForm(ctx);
    const save = (f: Partial<InstallmentPurchaseForm>) =>
      saveInstallmentPurchase(ctx.deps, ctx.active, editor, { ...form, ...f }, key());
    await expect(save({ downPayment: '1200' })).rejects.toMatchObject({
      issue: 'downPaymentTooLarge',
    });
    await expect(save({ counterpartyName: '' })).rejects.toMatchObject({ issue: 'counterparty' });
    await expect(save({ firstDueDate: '2026-11-01' })).rejects.toMatchObject({ issue: 'dueDate' });
    await expect(save({ count: '0' })).rejects.toMatchObject({ issue: 'schedule' });
  });
});

describe('the charge and early settlement forms (D6, Q1, Q5)', () => {
  it('adds a late fee, then settles in full with a rebate, a discount and a fee', async () => {
    const ctx = await setup();
    const { editor, form } = await phoneForm(ctx);
    const debt = await saveInstallmentPurchase(ctx.deps, ctx.active, editor, form, key());
    const charge = (await chargeEditor(ctx.deps, ctx.active, debt.id))!;
    await saveCharge(
      ctx.deps,
      ctx.active,
      charge,
      { ...charge.initial, amount: '25', localDateTime: '2026-11-04T13:00' },
      key(),
    );
    const screen = (await earlySettlementScreen(ctx.deps, ctx.active, debt.id))!;
    expect(screen.editor.owedMinor).toBe(108500);
    expect(rebatableCharges(screen.editor.debt).map((c) => c.leftMinor)).toEqual([6000, 2500]);
    const first = screen.charges[0]!.chargeId;
    const settle = {
      ...screen.initial,
      walletId: ctx.cash.id,
      rebates: { [first]: '60' },
      discount: '5',
      discountReason: 'Paid early',
      fee: '3',
      localDateTime: '2026-11-04T14:00',
    };
    expect(earlySettlementFormPreview(screen, settle)).toMatchObject({
      owedMinor: 108500,
      rebateMinor: 6000,
      discountMinor: 500,
      feeMinor: 300,
      finalPaymentMinor: 102000,
      walletChangeMinor: 102300,
      remainingAfterMinor: 0,
    });
    // A rebate above what is left of the charge is not offered.
    expect(
      earlySettlementFormPreview(screen, { ...settle, rebates: { [first]: '61' } }),
    ).toBeNull();
    await saveEarlySettlement(ctx.deps, ctx.active, screen, settle, key());
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    expect(detail.summary.status).toBe('settled');
    expect(await ctx.balance()).toBe(500000 - 20000 - 102300);
  });
});

describe('EP-117: "This is an asset" on the installment purchase form (ADR-054)', () => {
  it('records the asset, its debt and schedule; the price is never an expense; a retry adds nothing', async () => {
    const ctx = await setup();
    const { editor, form } = await phoneForm(ctx);
    const asset = {
      ...form,
      description: 'Car',
      categoryId: '',
      asAsset: true,
      assetKind: 'vehicle' as const,
      ownership: '100',
    };
    const saveKey = key();
    const debt = await saveInstallmentPurchase(ctx.deps, ctx.active, editor, asset, saveKey);
    await saveInstallmentPurchase(ctx.deps, ctx.active, editor, asset, saveKey);
    const stored = (await ctx.active.session.assets.get(editor.assetId))!;
    expect(stored.name).toBe('Car');
    expect(stored.financing).toEqual({ debtId: debt.id, principalMinor: 100000 });
    expect(debt.sourceAssetId).toBe(stored.id);
    const detail = (await debtDetail(ctx.active, debt.id, ctx.deps.clock.now()))!;
    // The financed 1,000 and the 60 charge added to what is owed.
    expect(detail.summary.outstandingMinor).toBe(106000);
    expect(detail.schedule?.versions).toHaveLength(1);
    // Only the down payment left the wallet.
    expect(await ctx.balance()).toBe(500000 - 20000);
    const november = await dashboard(
      ctx.deps,
      ctx.active,
      { kind: 'custom', period: { from: '2026-11-01', to: '2026-11-30' } },
      'SAR',
    );
    // The charge is an expense (ADR-021); the price is not.
    expect(november.summary?.expenseMinor).toBe(6000);

    // S33 shows how it was paid for; S15 names the asset and cannot void the debt on its own.
    const today = ctx.deps.clock.now().slice(0, 10);
    const s33 = (await assetDetail(ctx.active, stored.id, today))!;
    expect(s33.financed).toMatchObject({
      debtId: debt.id,
      counterpartyName: 'Tabby',
      priceMinor: 120000,
      downPaymentMinor: 20000,
      principalMinor: 100000,
      owedMinor: 106000,
      canCorrect: true,
    });
    expect(detail.sourceAsset).toEqual({ id: stored.id, name: 'Car' });
    expect(detail.canVoid).toBe(false);
    expect(detail.financing).not.toBeNull();

    // A price correction changes the financed principal only, with no cash.
    await correctFinancedAssetPrice(ctx.deps, ctx.active, stored, 110000, key());
    const corrected = (await assetDetail(ctx.active, stored.id, today))!;
    expect(corrected.financed).toMatchObject({
      priceMinor: 110000,
      principalMinor: 90000,
      owedMinor: 96000,
    });
    expect(await ctx.balance()).toBe(500000 - 20000);
  });

  it('asks for a name and a share, and no category for the price', async () => {
    const ctx = await setup();
    const { editor, form } = await phoneForm(ctx);
    const save = (f: Partial<InstallmentPurchaseForm>) =>
      saveInstallmentPurchase(
        ctx.deps,
        ctx.active,
        editor,
        { ...form, categoryId: '', asAsset: true, ...f },
        key(),
      );
    await expect(save({ description: ' ' })).rejects.toMatchObject({ issue: 'assetName' });
    await expect(save({ ownership: '0' })).rejects.toMatchObject({ issue: 'ownership' });
    await expect(save({ downPayment: '1200' })).rejects.toMatchObject({
      issue: 'downPaymentTooLarge',
    });
  });
});
