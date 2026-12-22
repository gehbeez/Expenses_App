// EP-043 PR D (owner, 2026-12-22): what S34, the holding screens and S07's Investment section
// read and save, against SQLite. Valuation age is display only (Q2); value and unrealized gain
// cover only valued holdings and say how many (incomplete valuations); each holding and wallet is
// counted once, and a tracked wallet is never also Available cash (Q1).
import type { Holding, Uuid } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  addGoldPrice,
  buyGold,
  createWallet,
  dashboard,
  holdingDetail,
  investmentWalletDetail,
  investmentsOverview,
  openTradeEditor,
  openTransactionEditor,
  parseGoldPrice,
  parseOpeningCost,
  saveExchangeRate,
  saveTrade,
  sellGold,
  startInvestmentTracking,
  tradeFormProblem,
  tradeNeedsConversion,
  tradePreview,
  TradeEditorNotFound,
  valuationStatus,
  walletDetail,
  walletOverview,
  type GoldBuyInput,
  type TradeEditor,
  type TradeForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x6a0000;
const key = () => uuid(n++);

async function setup(firstId = 0x6a1000) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId); // today 2026-11-04, Riyadh
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '100000' },
    key(),
  );
  return { ...ctx, cash };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const BAR = {
  name: '',
  form: 'bar' as const,
  purity: { kind: 'karat' as const, karat: 24 },
  currency: 'SAR' as const,
  note: '',
};

async function buy(
  s: Setup,
  holding: Holding | null,
  over: Partial<GoldBuyInput> = {},
): Promise<Holding> {
  const holdingId = holding?.id ?? key();
  await buyGold(
    s.deps,
    s.active,
    { holdingId, tradeId: key(), movementId: key() },
    {
      holding,
      newHolding: holding === null ? BAR : null,
      weight: '10',
      unit: 'g',
      walletId: s.cash.id,
      date: '2026-11-01',
      conversion: null,
      note: '',
      priceMinor: 250_000,
      makingChargesMinor: 0,
      taxMinor: 0,
      feesMinor: 0,
      ...over,
    },
    key(),
  );
  return (await s.active.session.holdings.get(holdingId))!;
}

const sell = (s: Setup, h: Holding, weight: string, grossMinor: number, date: string) =>
  sellGold(
    s.deps,
    s.active,
    { tradeId: key(), movementId: key() },
    {
      holding: h,
      weight,
      unit: 'g',
      walletId: s.cash.id,
      date,
      conversion: null,
      note: '',
      grossMinor,
      sellingCostsMinor: 0,
    },
    key(),
  );

const price = (s: Setup, h: Holding, priceMinor: number, date: string, unit = 'g' as const) =>
  addGoldPrice(s.deps, s.active, key(), {
    form: h.form,
    purity: h.purity,
    unit,
    currency: h.currency,
    priceMinor,
    date,
    note: '',
  });

const editor = (s: Setup, side: 'buy' | 'sell', holdingId: Uuid | null = null) =>
  openTradeEditor(s.deps, s.active, { side, holdingId });

const fill = (e: TradeEditor, over: Partial<TradeForm>): TradeForm => ({ ...e.form, ...over });

describe('valuationStatus (Q2, display only)', () => {
  it('is recent to 7 days, an estimate to 30, outdated after, unavailable without a date', () => {
    const today = '2026-11-30';
    expect(valuationStatus(null, today)).toEqual({ kind: 'unavailable' });
    expect(valuationStatus('2026-11-30', today)).toMatchObject({ kind: 'recent', ageDays: 0 });
    expect(valuationStatus('2026-11-23', today)).toMatchObject({ kind: 'recent', ageDays: 7 });
    expect(valuationStatus('2026-11-22', today)).toMatchObject({ kind: 'estimate', ageDays: 8 });
    expect(valuationStatus('2026-10-31', today)).toMatchObject({ kind: 'estimate', ageDays: 30 });
    expect(valuationStatus('2026-10-30', today)).toMatchObject({
      kind: 'outdated',
      date: '2026-10-30',
      ageDays: 31,
    });
  });

  it('never changes a figure: an old price values the holding exactly as a new one', async () => {
    const s = await setup();
    const h = await buy(s, null);
    await price(s, h, 30_000, '2026-09-01'); // 64 days before today
    const old = (await investmentsOverview(s.deps, s.active)).holdings[0]!;
    expect(old.status).toMatchObject({ kind: 'outdated', ageDays: 64 });
    expect(old.valueMinor).toBe(300_000);
    const s2 = await setup(0x6a2000);
    const h2 = await buy(s2, null);
    await price(s2, h2, 30_000, '2026-11-04');
    const recent = (await investmentsOverview(s2.deps, s2.active)).holdings[0]!;
    expect(recent.status).toMatchObject({ kind: 'recent', ageDays: 0 });
    expect(recent.valueMinor).toBe(old.valueMinor);
    // The stored price is unchanged by its age.
    expect((await s.active.session.holdings.listPrices())[0]!.priceMinor).toBe(30_000);
  });
});

describe('S34 totals (incomplete valuations, Q1)', () => {
  it('counts each holding once; value and unrealized gain cover valued holdings only', async () => {
    const s = await setup();
    const bar = await buy(s, null); // 10 g for 2,500.00
    const ring = await buy(s, null, {
      newHolding: { ...BAR, form: 'jewellery', purity: { kind: 'karat', karat: 21 } },
      weight: '4',
      priceMinor: 100_000,
    });
    await price(s, bar, 30_000, '2026-11-03'); // only the bar has a price
    const view = await investmentsOverview(s.deps, s.active);
    expect(view.holdings).toHaveLength(2);
    const [sar] = view.holdingTotals;
    expect(sar).toEqual({
      currency: 'SAR',
      count: 2,
      valued: 1,
      remainingCostMinor: 350_000, // both holdings: cost is known without a price
      valuedCostMinor: 250_000,
      valueMinor: 300_000, // never the ring at zero
      unrealizedGainMinor: 50_000,
      realizedGainMinor: 0,
      withheld: 0,
    });
    expect(view.holdings.find((r) => r.holding.id === ring.id)!.status).toEqual({
      kind: 'unavailable',
    });
  });

  it('keeps a sold holding apart, with its realized gain in the totals', async () => {
    const s = await setup();
    const h = await buy(s, null);
    await buy(s, h, { weight: '5', priceMinor: 140_000, date: '2026-11-02' });
    await sell(s, h, '15', 450_000, '2026-11-03');
    const view = await investmentsOverview(s.deps, s.active);
    expect(view.holdings).toHaveLength(0);
    expect(view.sold).toHaveLength(1);
    expect(view.holdingTotals[0]).toMatchObject({
      count: 0,
      valued: 0,
      remainingCostMinor: 0,
      realizedGainMinor: 60_000,
    });
  });

  it('keeps currencies apart, never converted', async () => {
    const s = await setup();
    const usd = await createWallet(
      s.deps,
      s.active,
      { name: 'Dollars', type: 'bank', currency: 'USD', openingBalance: '5000' },
      key(),
    );
    await buy(s, null);
    await buy(s, null, {
      newHolding: { ...BAR, currency: 'USD' },
      walletId: usd.id,
      priceMinor: 70_000,
    });
    const totals = (await investmentsOverview(s.deps, s.active)).holdingTotals;
    expect(totals.map((t) => [t.currency, t.remainingCostMinor])).toEqual([
      ['SAR', 250_000],
      ['USD', 70_000],
    ]);
  });

  it('never puts gold in wallet totals, and trades are neither income nor expense', async () => {
    const s = await setup();
    const h = await buy(s, null);
    await sell(s, h, '4', 120_000, '2026-11-03');
    const [sar] = (await walletOverview(s.active)).totals;
    // Cash only: 100,000.00 - 2,500.00 + 1,200.00. No gold value is added anywhere.
    expect(sar).toEqual({
      currency: 'SAR',
      totalMinor: 9_870_000,
      owedMinor: null,
      availableCashMinor: 9_870_000,
      investmentMinor: null,
    });
    const month = (await dashboard(s.deps, s.active, { kind: 'month' }, 'SAR')).summary!;
    expect(month).toMatchObject({ incomeMinor: 0, expenseMinor: 0 });
  });

  it('a tracked wallet is Investment, not Available cash, and counts once on S34', async () => {
    const s = await setup();
    const usd = await createWallet(
      s.deps,
      s.active,
      { name: 'Broker', type: 'bank', currency: 'USD', openingBalance: '1000' },
      key(),
    );
    await startInvestmentTracking(s.deps, s.active, usd, {
      periodId: key(),
      openingCostMinor: 375_000,
    });
    const usdTotal = (await walletOverview(s.active)).totals.find((t) => t.currency === 'USD')!;
    expect(usdTotal).toEqual({
      currency: 'USD',
      totalMinor: 100_000,
      owedMinor: null,
      availableCashMinor: 0,
      investmentMinor: 100_000,
    });
    expect(usdTotal.availableCashMinor + usdTotal.investmentMinor!).toBe(usdTotal.totalMinor);
    const view = await investmentsOverview(s.deps, s.active);
    expect(view.wallets).toHaveLength(1);
    expect(view.walletTotals).toEqual([
      {
        costCurrency: 'SAR',
        count: 1,
        valued: 0, // no rate yet: never valued at zero
        costMinor: 375_000,
        valuedCostMinor: 0,
        valueMinor: 0,
        unrealizedGainMinor: 0,
        realizedGainMinor: 0,
        uncosted: 0,
        incompleteGains: false,
      },
    ]);
    expect(view.wallets[0]!.status).toEqual({ kind: 'unavailable' });
    await saveExchangeRate(s.deps, s.active, { currency: 'USD', rate: '3.8' }, null);
    const row = (await investmentWalletDetail(s.deps, s.active, usd.id))!;
    expect(row.status).toMatchObject({ kind: 'recent', date: '2026-11-04' });
    expect(row.averageRate).toBe('3.75');
    expect(row.costedValueMinor).toBe(380_000);
    expect(row.unrealizedGainMinor).toBe(5_000);
    expect(await investmentWalletDetail(s.deps, s.active, s.cash.id)).toBeNull();
  });
});

describe('holding detail', () => {
  it('lists prices of its own form, purity and currency, newest first', async () => {
    const s = await setup();
    const h = await buy(s, null);
    await price(s, h, 29_000, '2026-10-01');
    await price(s, h, 30_000, '2026-11-02');
    await addGoldPrice(s.deps, s.active, key(), {
      form: 'coin',
      purity: h.purity,
      unit: 'g',
      currency: 'SAR',
      priceMinor: 99_000,
      date: '2026-11-03',
      note: '',
    });
    const detail = (await holdingDetail(s.deps, s.active, h.id))!;
    expect(detail.prices.map((p) => p.priceMinor)).toEqual([30_000, 29_000]);
    expect(detail.status).toMatchObject({ kind: 'recent', date: '2026-11-02', ageDays: 2 });
    expect(detail.wallets[s.cash.id]!.name).toBe('Cash');
    expect(await holdingDetail(s.deps, s.active, key())).toBeNull();
  });
});

describe('the buy and sell form', () => {
  it('buys a new holding in troy ounces, with charges in its cost; a retry posts once', async () => {
    const s = await setup();
    const e = await editor(s, 'buy');
    const form = fill(e, {
      weight: '1',
      unit: 'ozt',
      price: '7000',
      makingCharges: '150',
      tax: '50',
      fees: '',
      date: '2026-11-03',
    });
    expect(tradeFormProblem(e, form)).toBeNull();
    expect(tradePreview(e, form)).toMatchObject({ cashMinor: 720_000, costMinor: 720_000 });
    const trade = await saveTrade(s.deps, s.active, e, form);
    await saveTrade(s.deps, s.active, e, form); // a double tap or retry replays its key
    const trades = (await s.active.session.holdings.listTrades()).filter(
      (t) => t.holdingId === trade.holdingId,
    );
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({
      grams: '31.1034768',
      enteredUnit: 'ozt',
      amountMinor: 720_000,
    });
    const cash = await walletDetail(s.active, s.cash.id);
    expect(cash.wallet).toBeTruthy();
    // The S07 row of the trade opens its holding.
    expect(cash.history.find((r) => r.holdingId !== null)!.holdingId).toBe(trade.holdingId);
  });

  it("previews ADR-023's sale exactly: cost removed at the average, gain apart", async () => {
    const s = await setup();
    const h = await buy(s, null);
    await buy(s, h, { weight: '5', priceMinor: 140_000, date: '2026-11-02' });
    const e = await editor(s, 'sell', h.id);
    expect(e.heldGrams).toBe('15');
    const form = fill(e, { weight: '6', gross: '1800', date: '2026-11-03' });
    expect(tradePreview(e, form)).toEqual({
      cashMinor: 180_000,
      costMinor: 180_000,
      costRemovedMinor: 156_000,
      realizedGainMinor: 24_000,
      heldAfterGrams: '9',
    });
    await saveTrade(s.deps, s.active, e, form);
    const detail = (await holdingDetail(s.deps, s.active, h.id))!;
    expect(detail.figures).toMatchObject({
      grams: '9',
      remainingCostMinor: 234_000,
      realizedGainMinor: 24_000,
    });
  });

  it('refuses a sale above what is held on its date, and selling costs at or above the sale', async () => {
    const s = await setup();
    const h = await buy(s, null);
    const e = await editor(s, 'sell', h.id);
    expect(tradeFormProblem(e, fill(e, { weight: '11', gross: '100' }))).toBe('oversold');
    // Before the purchase nothing was held.
    expect(tradeFormProblem(e, fill(e, { weight: '1', gross: '100', date: '2026-10-31' }))).toBe(
      'oversold',
    );
    expect(tradeFormProblem(e, fill(e, { weight: '1', gross: '100', sellingCosts: '100' }))).toBe(
      'sellingCosts',
    );
    expect(tradeFormProblem(e, fill(e, { weight: '1', gross: '100', date: '2026-11-05' }))).toBe(
      'date',
    );
    await expect(
      saveTrade(s.deps, s.active, e, fill(e, { weight: '11', gross: '100' })),
    ).rejects.toThrow();
    expect((await s.active.session.holdings.listTrades()).length).toBe(1);
  });

  it('converts from another wallet currency by a typed rate or amount, never inferred', async () => {
    const s = await setup();
    const usd = await createWallet(
      s.deps,
      s.active,
      { name: 'Dollars', type: 'bank', currency: 'USD', openingBalance: '5000' },
      key(),
    );
    // A rate in the table is never used for a trade (ADR-031).
    await saveExchangeRate(s.deps, s.active, { currency: 'USD', rate: '3.9' }, null);
    const e = await editor(s, 'buy');
    const base = fill(e, { walletId: usd.id, weight: '10', price: '700', currency: 'SAR' });
    expect(tradeNeedsConversion(e, base)).toBe(true);
    expect(tradeFormProblem(e, base)).toBe('rate');
    const byRate = { ...base, rate: '3.75' };
    expect(tradePreview(e, byRate)).toMatchObject({ cashMinor: 70_000, costMinor: 262_500 });
    const byAmount = { ...base, conversionMode: 'amount' as const, converted: '2630' };
    expect(tradePreview(e, byAmount)).toMatchObject({ cashMinor: 70_000, costMinor: 263_000 });
    const trade = await saveTrade(s.deps, s.active, e, byRate);
    const stored = (await s.active.session.holdings.listTrades()).find((t) => t.id === trade.id)!;
    expect(stored.conversion).toMatchObject({ rate: '3.75', rateDate: '2026-11-04' });
    expect((await holdingDetail(s.deps, s.active, trade.holdingId))!.figures).toMatchObject({
      remainingCostMinor: 262_500,
    });
  });

  it('a sell form needs a live holding', async () => {
    const s = await setup();
    await expect(editor(s, 'sell')).rejects.toBeInstanceOf(TradeEditorNotFound);
    await expect(editor(s, 'buy', key())).rejects.toBeInstanceOf(TradeEditorNotFound);
  });
});

describe('S07 and S04 helpers', () => {
  it("opens S04's transfer into the wallet S07 names", async () => {
    const s = await setup();
    const usd = await createWallet(
      s.deps,
      s.active,
      { name: 'Broker', type: 'bank', currency: 'USD', openingBalance: '0' },
      key(),
    );
    const e = await openTransactionEditor(s.deps, s.active, {
      action: 'create',
      type: 'transfer',
      toWalletId: usd.id,
    });
    expect(e.form.destinationWalletId).toBe(usd.id);
  });

  it('reads an opening cost as unknown, zero or an amount; a price must be above zero', () => {
    expect(parseOpeningCost('', 'SAR')).toBeNull();
    expect(parseOpeningCost('0', 'SAR')).toBe(0);
    expect(parseOpeningCost('12.5', 'SAR')).toBe(1250);
    expect(parseOpeningCost('abc', 'SAR')).toBe('invalid');
    expect(parseGoldPrice('0', 'SAR')).toBeNull();
    expect(parseGoldPrice('300', 'SAR')).toBe(30_000);
  });
});
