// EP-060 (S24) and EP-117 with EP-044 (S27), against SQLite (Release 2 plan, D3 to D5).
// S24's figures today are S34's, field by field; its history uses the trades and prices of each
// month end; gains are simple, over cost. A financed asset counts once on S27 at your share of its
// value, and its debt once, as what you owe; the down payment left the wallet and nothing else did.
import { describe, expect, it } from 'vitest';
import type { Holding, Uuid } from '@expense-planner/contracts';
import { outstandingOf } from '@expense-planner/domain';
import {
  addGoldPrice,
  buyAssetFinanced,
  buyGold,
  createWallet,
  investmentDashboard,
  investmentsOverview,
  netWorthView,
  sellGold,
  walletOverview,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x5c0000;
const key = () => uuid(n++);

async function setup() {
  // Today is 10 December 2026 in Riyadh.
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x5c1000, '2026-12-10T09:00:00.000Z');
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '100000' },
    key(),
  );
  return { ...ctx, cash };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function buy(
  s: Setup,
  holdingId: Uuid,
  create: boolean,
  grams: string,
  date: string,
  priceMinor: number,
) {
  await buyGold(
    s.deps,
    s.active,
    { holdingId, tradeId: key(), movementId: key() },
    {
      holding: null,
      newHolding: create
        ? { name: '', form: 'bar', purity: { kind: 'karat', karat: 24 }, currency: 'SAR', note: '' }
        : null,
      weight: grams,
      unit: 'g',
      walletId: s.cash.id,
      date,
      conversion: null,
      note: '',
      priceMinor,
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

describe('EP-060: investment dashboard (S24)', () => {
  it('shows S34’s figures today and each month at its own trades and prices', async () => {
    const s = await setup();
    expect(await investmentDashboard(s.deps, s.active, { currency: null })).toBeNull();
    const gold = await buy(s, key(), true, '10', '2026-10-05', 250_000);
    await price(s, gold, 26_000, '2026-10-20');
    await price(s, gold, 30_000, '2026-12-05');
    await sellGold(
      s.deps,
      s.active,
      { tradeId: key(), movementId: key() },
      {
        holding: gold,
        weight: '4',
        unit: 'g',
        walletId: s.cash.id,
        date: '2026-11-10',
        conversion: null,
        note: '',
        grossMinor: 120_000,
        sellingCostsMinor: 0,
      },
      key(),
    );

    const view = (await investmentDashboard(s.deps, s.active, { currency: null }))!;
    const s34 = await investmentsOverview(s.deps, s.active);
    expect(view.currency).toBe('SAR');
    expect(view.gold).toEqual(s34.holdingTotals.find((t) => t.currency === 'SAR'));
    expect(view.gold).toMatchObject({
      remainingCostMinor: 150_000,
      valueMinor: 180_000,
      unrealizedGainMinor: 30_000,
      realizedGainMinor: 20_000,
    });
    expect(view.goldGainBasisPoints).toBe(2_000);
    expect(view.wallets).toBeNull();

    // History: no point before the purchase; October at the 20 October price; November after the
    // sale, still at October's price; today equals today's figures.
    expect(view.goldHistory.map((p) => p.asOf)).toEqual(['2026-10-31', '2026-11-30', '2026-12-10']);
    const [oct, nov, today] = view.goldHistory;
    expect(oct).toMatchObject({ remainingCostMinor: 250_000, valueMinor: 260_000 });
    expect(nov).toMatchObject({
      remainingCostMinor: 150_000,
      valueMinor: 156_000,
      realizedGainMinor: 20_000,
    });
    for (const field of [
      'count',
      'valued',
      'remainingCostMinor',
      'valuedCostMinor',
      'valueMinor',
      'unrealizedGainMinor',
      'realizedGainMinor',
      'withheld',
    ] as const) {
      expect(today![field]).toBe(view.gold![field]);
    }
  });
});

describe('EP-117 with EP-044: a financed asset on S27', () => {
  it('counts the asset once at your share and its debt once; only the down payment left cash', async () => {
    const s = await setup();
    const before = (await netWorthView(s.deps, s.active, { currency: 'SAR' }))!.position;
    const asset = await buyAssetFinanced(
      s.deps,
      s.active,
      {
        assetId: key(),
        debtId: key(),
        name: 'Car',
        kind: 'vehicle',
        valueMinor: 5_000_000,
        ownershipBasisPoints: 10_000,
        note: null,
        currency: 'SAR',
        priceMinor: 5_000_000,
        downPayment: { walletId: s.cash.id, movementId: key(), amountMinor: 1_000_000 },
        personId: null,
        counterpartyName: 'Dealer',
        dueDate: null,
        debtNote: null,
        charges: [],
        occurredAt: '2026-12-01T09:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-12-01',
      },
      key(),
    );
    const debt = (await s.active.session.debts.get(asset.financing!.debtId))!;
    const owed = outstandingOf(debt, await s.active.session.debts.settlementsOf(debt.id));
    expect(owed).toBe(4_000_000);

    const view = (await netWorthView(s.deps, s.active, { currency: 'SAR' }))!;
    const p = view.position;
    const cash = (await walletOverview(s.active)).totals.find((t) => t.currency === 'SAR')!;
    expect(p.walletsMinor).toBe(cash.totalMinor);
    expect(p.walletsMinor).toBe(before.walletsMinor - 1_000_000);
    expect(p.assetsMinor).toBe(5_000_000);
    expect(p.payablesMinor).toBe(owed);
    // Net worth moves by nothing: 1,000,000 cash became part of a 5,000,000 asset with 4,000,000
    // owed on it. Each record counts once, on one line.
    expect(p.netWorthMinor).toBe(before.netWorthMinor);
    expect(p.items.filter((i) => i.id === asset.id)).toHaveLength(1);
    expect(p.items.filter((i) => i.id === debt.id)).toHaveLength(1);
    const ids = p.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
