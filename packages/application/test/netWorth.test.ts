// EP-044 (S27; Release 2 plan, D2 and D3), against SQLite: today's net worth equals what S06, S33,
// S34 and S15 already show for the same records, each counted once; past points use the records
// of their dates; a holding without a price is missing, never zero; the combined estimate is
// today's only, at the user's rates.
import { describe, expect, it } from 'vitest';
import type { Holding, Uuid } from '@expense-planner/contracts';
import {
  addGoldPrice,
  assetsView,
  buyGold,
  createWallet,
  debtEditor,
  debtTotalsOf,
  holdingsView,
  netWorthView,
  openAssetEditor,
  saveAsset,
  saveDebt,
  saveExchangeRate,
  walletOverview,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x5a0000;
const key = () => uuid(n++);

async function setup() {
  // Today is 10 December 2026 in Riyadh.
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x5a1000, '2026-12-10T09:00:00.000Z');
  const wallet = (name: string, type: string, currency: string, openingBalance: string) =>
    createWallet(ctx.deps, ctx.active, { name, type, currency, openingBalance }, key());
  const cash = await wallet('Cash', 'cash', 'SAR', '100000');
  const card = await wallet('Card', 'credit', 'SAR', '-500');
  const usd = await wallet('Dollars', 'bank', 'USD', '300');
  return { ...ctx, cash, card, usd };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function asset(s: Setup) {
  const editor = await openAssetEditor(s.deps, s.active, null);
  return saveAsset(
    s.deps,
    s.active,
    editor,
    {
      ...editor.form,
      name: 'Flat',
      kind: 'property',
      date: '2026-10-01',
      value: '40000',
      ownership: '50',
      walletId: s.cash.id,
      paid: '20000',
    },
    key(),
  );
}

async function gold(s: Setup): Promise<Holding> {
  const holdingId: Uuid = key();
  await buyGold(
    s.deps,
    s.active,
    { holdingId, tradeId: key(), movementId: key() },
    {
      holding: null,
      newHolding: {
        name: '',
        form: 'bar',
        purity: { kind: 'karat', karat: 24 },
        currency: 'SAR',
        note: '',
      },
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
    },
    key(),
  );
  return (await s.active.session.holdings.get(holdingId))!;
}

const price = (s: Setup, h: Holding, priceMinor: number, date: string) =>
  addGoldPrice(s.deps, s.active, key(), {
    form: h.form,
    purity: h.purity,
    unit: 'g',
    currency: h.currency,
    priceMinor,
    date,
    note: '',
  });

async function debt(s: Setup, direction: 'payable' | 'receivable', amount: string, at: string) {
  const editor = (await debtEditor(s.deps, s.active, { action: 'create' }))!;
  return saveDebt(
    s.deps,
    s.active,
    editor,
    {
      ...editor.initial,
      direction,
      counterpartyName: direction === 'payable' ? 'Bank' : 'Sara',
      amount,
      currency: 'SAR',
      walletId: s.cash.id,
      dueDate: '',
      localDateTime: at,
    },
    key(),
  );
}

describe('EP-044: net worth (S27)', () => {
  it('equals the S06, S33, S34 and S15 figures for the same records, each counted once', async () => {
    const s = await setup();
    await asset(s);
    const h = await gold(s);
    await price(s, h, 26_000, '2026-12-01');
    await debt(s, 'payable', '3000', '2026-11-20T10:00');
    await debt(s, 'receivable', '1000', '2026-11-21T10:00');

    const view = (await netWorthView(s.deps, s.active, { currency: null }))!;
    expect(view.currencies).toEqual(['SAR', 'USD']);
    const p = view.position;

    const sar = (await walletOverview(s.active)).totals.find((t) => t.currency === 'SAR')!;
    // S06's total keeps credit balances signed; net worth splits them into an asset and a debt.
    expect(
      p.walletsMinor + p.investmentWalletsMinor + p.creditInCreditMinor - p.creditOwedMinor,
    ).toBe(sar.totalMinor);
    expect(p.creditOwedMinor).toBe(sar.owedMinor);

    const assets = (await assetsView(s.active, view.today)).totals.find(
      (t) => t.currency === 'SAR',
    )!;
    expect(p.assetsMinor).toBe(assets.shareMinor);
    expect(p.assetsMinor).toBe(2_000_000); // half of 40,000

    const holdings = (await holdingsView(s.active, view.today)).totals.find(
      (t) => t.currency === 'SAR',
    )!;
    expect(p.goldMinor).toBe(holdings.valueMinor);
    expect(p.goldMinor).toBe(260_000);

    const debts = await debtTotalsOf(s.active);
    const owed = (d: 'payable' | 'receivable') =>
      debts.find((t) => t.currency === 'SAR' && t.direction === d)?.outstandingMinor ?? 0;
    expect(p.payablesMinor).toBe(owed('payable'));
    expect(p.receivablesMinor).toBe(owed('receivable'));

    expect(p.netWorthMinor).toBe(p.totalAssetsMinor - p.totalLiabilitiesMinor);
    expect(p.missing).toEqual([]);
    const ids = p.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);

    expect(view.goldValuation).toMatchObject({ kind: 'estimate', date: '2026-12-01' });
    expect(view.assetsValuation).toMatchObject({ kind: 'outdated', date: '2026-10-01' });
  });

  it('builds the trend from each date’s records and lists unpriced gold as missing', async () => {
    const s = await setup();
    await asset(s);
    const h = await gold(s);
    // Only a December price: November's month end holds the gold with no price for that date.
    await price(s, h, 26_000, '2026-12-01');
    const view = (await netWorthView(s.deps, s.active, { currency: 'SAR' }))!;
    expect(view.trend).toHaveLength(13);
    expect(view.trend[0]!.asOf).toBe('2025-12-31');
    const sep = view.trend.find((t) => t.asOf === '2026-09-30')!;
    const oct = view.trend.find((t) => t.asOf === '2026-10-31')!;
    const nov = view.trend.find((t) => t.asOf === '2026-11-30')!;
    const today = view.trend[view.trend.length - 1]!;
    // The wallets existed from their opening (today's clock): no earlier point holds them, the
    // flat is bought on 1 October, the gold on 1 November.
    expect(sep.totalAssetsMinor).toBe(0);
    expect(oct.missing).toBe(0);
    expect(nov.missing).toBe(1);
    expect(today.missing).toBe(0);
    expect(today.netWorthMinor).toBe(view.position.netWorthMinor);
  });

  it('combines today’s currencies only at the user’s rates, as an estimate', async () => {
    const s = await setup();
    const before = (await netWorthView(s.deps, s.active, { currency: null }))!;
    expect(before.estimate.status).toBe('missingRates');
    await saveExchangeRate(s.deps, s.active, { currency: 'USD', rate: '3.75' }, null);
    const after = (await netWorthView(s.deps, s.active, { currency: 'USD' }))!;
    expect(after.currency).toBe('USD');
    expect(after.position.walletsMinor).toBe(30_000);
    expect(after.estimate).toMatchObject({
      status: 'estimate',
      total: {
        currency: 'SAR',
        amountMinor: before.positions.find((p) => p.currency === 'SAR')!.netWorthMinor + 112_500,
      },
    });
  });
});
