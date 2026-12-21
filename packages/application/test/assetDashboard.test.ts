// EP-059: S23 Assets dashboard (Batch 13 PR B; Q1 to Q4 and the owner's clarifications of
// 2026-12-20), against SQLite. Figures as of the period's end, never later rows; unrealized gain
// only with a known cost; realized gains of part and full sales, undone ones and unknown costs left
// out; linked income and costs equal the S03 lists they open; upcoming expenses never counted.
import type { HistoryFilter, Uuid } from '@expense-planner/contracts';
import { flowTotals } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import {
  addAssetOwnership,
  addAssetValuation,
  assetDashboard,
  assetDetail,
  createRecurringRule,
  createWallet,
  historyFilterFromParams,
  historyFilterToParams,
  incomeReturnEditor,
  openAssetEditor,
  openRefundEditor,
  saveAsset,
  saveIncomeReturn,
  saveRefund,
  sellAsset,
  setRuleAsset,
  setTransactionAsset,
  transactionHistory,
  undoAssetPartSale,
  type AssetDashboardQuery,
  type AssetForm,
  type AssetSaleForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x590000;
const key = () => uuid(n++);

async function setup() {
  // Today is 5 January 2027 in Riyadh, so December's sales and returns are in the past.
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x591000, '2027-01-05T09:00:00.000Z');
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '1000000' },
    key(),
  );
  const categories = await ctx.active.session.categories.list();
  const rent = categories.find((c) => c.seedKey === 'housing_rent')!;
  const salary = categories.find((c) => c.seedKey === 'salary')!;
  return { ...ctx, cash, rent, salary };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function addAsset(s: Setup, changes: Partial<AssetForm>): Promise<Uuid> {
  const editor = await openAssetEditor(s.deps, s.active, null);
  const asset = await saveAsset(
    s.deps,
    s.active,
    editor,
    { ...editor.form, date: '2026-10-01', ...changes },
    key(),
  );
  return asset.id;
}

const current = async (s: Setup, id: Uuid) => (await assetDetail(s.active, id, '2027-01-05'))!;

async function sell(s: Setup, id: Uuid, form: Partial<AssetSaleForm>) {
  const d = await current(s, id);
  const rows = await s.active.session.assets.listOwnership();
  return sellAsset(
    s.deps,
    s.active,
    d.asset,
    rows,
    d.saleWallets,
    { movementId: key(), saleId: key() },
    {
      portion: 'part',
      percentSold: '25',
      walletId: s.cash.id,
      gross: '0',
      sellingCosts: '0',
      date: '2026-12-01',
      note: '',
      ...form,
    },
    key(),
  );
}

/** An income or expense recorded on a date and linked to an asset. */
async function linked(
  s: Setup,
  assetId: Uuid,
  kind: 'income' | 'expense',
  amountMinor: number,
  date: string,
) {
  const id = key();
  await s.active.session.transactions.record(
    {
      transactionId: id,
      kind,
      walletId: s.cash.id,
      categoryId: kind === 'income' ? s.salary.id : s.rent.id,
      amountMinor,
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      occurredAt: `${date}T09:00:00.000Z`,
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: date,
    },
    key(),
  );
  await setTransactionAsset(s.deps, s.active, id, assetId);
  return id;
}

const view = async (s: Setup, from: string, to: string) =>
  (await assetDashboard(s.deps, s.active, {
    range: { kind: 'custom', period: { from, to } },
    currency: null,
  }))!;

/** What a drill-down lists: its rows' ids and the S03 totals built from them. */
async function listed(s: Setup, filter: HistoryFilter) {
  const page = await transactionHistory(s.active, filter, null, Number.MAX_SAFE_INTEGER);
  const flow = flowTotals(page.items, page.reporting).find((f) => f.currency === 'SAR');
  return {
    ids: page.items.map((i) =>
      i.type === 'refund' ? i.refund.id : i.type === 'transaction' ? i.transaction.id : '',
    ),
    flow,
  };
}

/**
 * Flat: bought 1 Oct 2026 for 80,000 cash, valued 400,000, all yours.
 * Land: already owned, cost unknown, valued 100,000, 50% yours; 40% from 1 Dec.
 * Car: received 15 Nov at an explicit zero cost, valued 20,000, all yours.
 */
async function portfolio(s: Setup) {
  const flat = await addAsset(s, {
    name: 'Flat',
    kind: 'property',
    value: '400000',
    walletId: s.cash.id,
    paid: '80000',
  });
  const land = await addAsset(s, {
    name: 'Land',
    kind: 'land',
    value: '100000',
    ownership: '50',
    acquisition: 'owned',
    historicalCost: '',
  });
  const car = await addAsset(s, {
    name: 'Car',
    kind: 'vehicle',
    value: '20000',
    date: '2026-11-15',
    acquisition: 'owned',
    historicalCost: '0',
  });
  return { flat, land, car };
}

describe('EP-059: S23 as of a date (Q1, Q2)', () => {
  it('uses the share, cost and valuation of the period end; never a later row', async () => {
    const s = await setup();
    const { flat, land, car } = await portfolio(s);
    const flatAsset = (await current(s, flat)).asset;
    await addAssetValuation(s.deps, s.active, flatAsset, key(), {
      date: '2026-12-10',
      amount: '500000',
      note: '',
    });
    await addAssetValuation(s.deps, s.active, flatAsset, key(), {
      date: '2027-01-03',
      amount: '600000',
      note: '',
    });
    await addAssetOwnership(s.deps, s.active, (await current(s, land)).asset, key(), {
      date: '2026-12-01',
      amount: '40',
      note: '',
    });

    const october = await view(s, '2026-10-01', '2026-10-31');
    expect(october.query.asOf).toBe('2026-10-31');
    // The car arrived in November: not held yet.
    expect(october.assets.map((r) => r.name)).toEqual(['Flat', 'Land']);

    const november = await view(s, '2026-11-01', '2026-11-30');
    expect(november.assets.map((r) => [r.name, r.shareMinor, r.valueMinor, r.costMinor])).toEqual([
      ['Flat', 40000000, 40000000, 8000000],
      ['Land', 5000000, 10000000, null],
      ['Car', 2000000, 2000000, 0],
    ]);
    expect(november.held).toEqual({
      count: 3,
      shareMinor: 47000000,
      valueMinor: 52000000,
      // Known costs only: the flat's 80,000 and the car's explicit zero.
      costMinor: 8000000,
      unrealizedGainMinor: 32000000 + 2000000,
      unknownCostCount: 1,
    });
    expect(november.byKind.map((k) => [k.kind, k.count, k.shareMinor])).toEqual([
      ['vehicle', 1, 2000000],
      ['property', 1, 40000000],
      ['land', 1, 5000000],
    ]);

    // December: the 10 Dec valuation and Land's 40%, but not the 3 Jan valuation.
    const december = await view(s, '2026-12-01', '2026-12-31');
    const row = (name: string) => december.assets.find((r) => r.name === name)!;
    expect(row('Flat')).toMatchObject({ valueMinor: 50000000, valuedOn: '2026-12-10' });
    expect(row('Land')).toMatchObject({ basisPoints: 4000, shareMinor: 4000000 });

    // Today (January): the 3 Jan valuation applies.
    const january = (await assetDashboard(s.deps, s.active, {
      range: { kind: 'thisMonth' },
      currency: null,
    }))!;
    expect(january.query.asOf).toBe('2027-01-05');
    expect(january.assets.find((r) => r.assetId === flat)!.valueMinor).toBe(60000000);
    void car;
  });
});

describe('EP-059: S23 sales in a period (Q4)', () => {
  it('counts part and full sales by date, leaving out undone ones and unknown costs', async () => {
    const s = await setup();
    const { flat, land, car } = await portfolio(s);
    // Flat: 25% for 130,000 less 5,000 on 15 Dec; cost 20,000 of 80,000, gain 105,000.
    await sell(s, flat, { date: '2026-12-15', gross: '130000', sellingCosts: '5000' });
    // Land: 10 of its 50 points on 20 Dec, cost unknown.
    await sell(s, land, { date: '2026-12-20', percentSold: '10', gross: '9000' });
    // Car: a part sale undone, then sold in full on 28 Dec for 15,000 (cost zero).
    const undone = await sell(s, car, { date: '2026-12-02', percentSold: '50', gross: '1000' });
    await undoAssetPartSale(s.deps, s.active, undone, undone.partSales![0]!.id, key());
    await sell(s, car, { portion: 'all', date: '2026-12-28', gross: '15000' });

    const december = await view(s, '2026-12-01', '2026-12-31');
    expect(december.sales.lines.map((l) => [l.name, l.kind, l.proceedsMinor, l.gainMinor])).toEqual(
      [
        ['Car', 'sold', 1500000, 1500000],
        ['Land', 'part', 900000, null],
        ['Flat', 'part', 12500000, 10500000],
      ],
    );
    expect(december.sales.gainMinor).toBe(12000000);
    expect(december.sales.unknownCostCount).toBe(1);
    // Held at 31 Dec: the car is gone; the flat's share and cost are those after its sale.
    expect(december.assets.map((r) => [r.name, r.basisPoints, r.costMinor])).toEqual([
      ['Flat', 7500, 6000000],
      ['Land', 4000, null],
    ]);
    expect(december.held.unrealizedGainMinor).toBe(30000000 - 6000000);

    // November: nothing sold yet, the car still held, everything at its November share.
    const november = await view(s, '2026-11-01', '2026-11-30');
    expect(november.sales).toEqual({ gainMinor: null, unknownCostCount: 0, lines: [] });
    expect(november.assets.find((r) => r.name === 'Flat')).toMatchObject({
      basisPoints: 10000,
      costMinor: 8000000,
    });
    expect(november.assets.map((r) => r.name)).toContain('Car');
  });
});

describe('EP-059: S23 linked income and costs reconcile with S03 (Q3)', () => {
  it('refunds and returns follow their original, in their own month; voids count nothing', async () => {
    const s = await setup();
    const { flat, land } = await portfolio(s);
    const rent = await linked(s, flat, 'income', 500000, '2026-11-20');
    const repair = await linked(s, flat, 'expense', 120000, '2026-11-22');
    const voided = await linked(s, land, 'expense', 30000, '2026-11-25');
    const t = (await s.active.session.transactions.get(voided))!;
    await s.active.session.transactions.void(t.id, t.version, key());
    const refundEditor = await openRefundEditor(s.deps, s.active, {
      action: 'create',
      originalId: repair,
    });
    await saveRefund(
      s.deps,
      s.active,
      refundEditor,
      { ...refundEditor.form, amount: '200', localDateTime: '2026-12-05T10:00' },
      key(),
    );
    const returnEditor = (await incomeReturnEditor(s.deps, s.active, rent))!;
    await saveIncomeReturn(
      s.deps,
      s.active,
      returnEditor,
      { ...returnEditor.initial, amount: '500', localDateTime: '2026-12-10T10:00' },
      key(),
    );
    // Not linked to an asset: never counted.
    await s.active.session.transactions.record(
      {
        transactionId: key(),
        kind: 'expense',
        walletId: s.cash.id,
        categoryId: s.rent.id,
        amountMinor: 777,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        occurredAt: '2026-11-23T09:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-23',
      },
      key(),
    );

    const november = await view(s, '2026-11-01', '2026-11-30');
    expect(november.operating).toEqual({
      income: { grossMinor: 500000, backMinor: 0, netMinor: 500000 },
      expenses: { grossMinor: 120000, backMinor: 0, netMinor: 120000 },
      netMinor: 380000,
    });
    const december = await view(s, '2026-12-01', '2026-12-31');
    expect(december.operating).toEqual({
      income: { grossMinor: 0, backMinor: 50000, netMinor: -50000 },
      expenses: { grossMinor: 0, backMinor: 20000, netMinor: -20000 },
      netMinor: -30000,
    });

    // Each figure equals the S03 list it opens, row for row.
    for (const v of [november, december]) {
      const income = await listed(s, v.drill.income);
      const expenses = await listed(s, v.drill.expenses);
      expect((income.flow?.incomeMinor ?? 0) - (income.flow?.incomeReturnsMinor ?? 0)).toBe(
        v.operating.income.netMinor,
      );
      expect((expenses.flow?.expenseMinor ?? 0) - (expenses.flow?.refundsMinor ?? 0)).toBe(
        v.operating.expenses.netMinor,
      );
    }
    // S03 lists the voided repair as voided; it counts in neither the list's total nor S23.
    expect([...(await listed(s, november.drill.expenses)).ids].sort()).toEqual(
      [repair, voided].sort(),
    );
    expect((await listed(s, december.drill.expenses)).ids).toHaveLength(1);
    expect((await listed(s, december.drill.income)).ids).toHaveLength(1);
    // The valuations and the acquisition cash are apart from the operating lines.
    expect(november.held.shareMinor).toBe(47000000);
  });
});

describe('EP-059: S23 upcoming recurring asset expenses', () => {
  it('lists the next 30 days from today whatever the period, and counts them nowhere', async () => {
    const s = await setup();
    const { flat } = await portfolio(s);
    const rule = async (title: string, anchorDate: string) => {
      const r = await createRecurringRule(s.deps, s.active, {
        title,
        postingMode: 'confirm',
        defaults: {
          type: 'expense',
          amountMinor: 25000,
          walletId: s.cash.id,
          destinationWalletId: null,
          destinationAmountMinor: null,
          categoryId: s.rent.id,
          priority: null,
          note: null,
          excludeFromBalance: false,
          feeMinor: null,
        },
        schedule: {
          frequency: 'monthly',
          interval: 1,
          weekdays: [],
          dayOfMonth: Number(anchorDate.slice(8)),
          month: null,
          anchorDate,
          localTime: '09:00',
          end: { kind: 'none' },
        },
      });
      await setRuleAsset(s.deps, s.active, r.id, flat);
      return r;
    };
    await rule('Service charge', '2027-01-20');
    await rule('Insurance', '2027-03-01');
    const query: AssetDashboardQuery = {
      range: { kind: 'custom', period: { from: '2026-11-01', to: '2026-11-30' } },
      currency: null,
    };
    const v = (await assetDashboard(s.deps, s.active, query))!;
    expect(v.upcoming.rows.map((r) => [r.title, r.date, r.assetName, r.amountMinor])).toEqual([
      ['Service charge', '2027-01-20', 'Flat', 25000],
    ]);
    expect(v.upcoming.totalMinor).toBe(25000);
    expect(v.operating.expenses.grossMinor).toBe(0);
  });

  it('is empty with no asset, and keeps currencies apart', async () => {
    const s = await setup();
    expect(
      await assetDashboard(s.deps, s.active, { range: { kind: 'allTime' }, currency: null }),
    ).toBeNull();
    await createWallet(
      s.deps,
      s.active,
      { name: 'Dollars', type: 'bank', currency: 'USD', openingBalance: '0' },
      key(),
    );
    await addAsset(s, {
      name: 'Flat',
      kind: 'property',
      value: '1000',
      acquisition: 'owned',
      historicalCost: '',
    });
    await addAsset(s, {
      name: 'Boat',
      kind: 'other',
      value: '500',
      currency: 'USD',
      acquisition: 'owned',
      historicalCost: '100',
    });
    const sar = (await assetDashboard(s.deps, s.active, {
      range: { kind: 'allTime' },
      currency: null,
    }))!;
    expect(sar.currencies).toEqual(['SAR', 'USD']);
    expect(sar.query.currency).toBe('SAR');
    expect(sar.assets.map((r) => r.name)).toEqual(['Flat']);
    const usd = (await assetDashboard(s.deps, s.active, {
      range: { kind: 'allTime' },
      currency: 'USD',
    }))!;
    expect(usd.assets.map((r) => [r.name, r.shareMinor, r.unrealizedGainMinor])).toEqual([
      ['Boat', 50000, 40000],
    ]);
  });
});

describe('EP-059: the asset facet in links', () => {
  it('round-trips through link parameters', async () => {
    const s = await setup();
    const { flat } = await portfolio(s);
    const v = (await assetDashboard(s.deps, s.active, {
      range: { kind: 'allTime' },
      currency: null,
    }))!;
    const params = historyFilterToParams(v.drill.expenses);
    expect(params.asset?.split(',')).toContain(flat);
    expect(historyFilterFromParams(params)).toEqual(v.drill.expenses);
  });
});
