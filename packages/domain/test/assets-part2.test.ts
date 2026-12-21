// EP-042 part 2 (ADR-029; Batch 13 plan, F1 to F4): cost basis, part sales, selling costs,
// co-owners and depreciation. Nothing here counts as income or expense.
import { describe, expect, it } from 'vitest';
import type {
  Asset,
  AssetOwnership,
  AssetValuation,
  LedgerCommand,
} from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  assetAsOf,
  assetFigures,
  cashFlow,
  costBasisOf,
  depreciatedValueOn,
  emptyLedger,
  ownershipOn,
  ownershipProblem,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import {
  DEVICE,
  ISSUED_AT,
  OWNER,
  WHEN,
  command,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const CASH = uuid(1);
const BANK = uuid(2);
const ASSET = uuid(0x700);
const BUY = uuid(0x701);
const SELL = uuid(0x702);
const PART1 = uuid(0x710);
const PART1_MOVE = uuid(0x711);
const PART2 = uuid(0x712);
const PART2_MOVE = uuid(0x713);
const PERSON = uuid(0x800);
const ids = sequentialIds();

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result.state;
}

function rejection(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  return result.outcome.message;
}

const start = (): LedgerState =>
  apply(emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR')]), opening(1, 1_000_000));

const acquire = (extra: Record<string, unknown> = {}) =>
  command('asset.acquire', {
    assetId: ASSET,
    name: 'Land',
    kind: 'land',
    currency: 'SAR',
    valueMinor: 900_000,
    ownershipBasisPoints: 10_000,
    note: null,
    cash: { walletId: CASH, movementId: BUY, amountMinor: 300_000 },
    ...WHEN,
    ...extra,
  } as never);

const on = (date: string) => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});

const sellPart = (
  version: number,
  extra: Partial<{
    saleId: string;
    movementId: string;
    basisPointsSold: number;
    heldBasisPoints: number;
    grossMinor: number;
    sellingCostsMinor: number;
    date: string;
    key: string;
  }> = {},
) => {
  const gross = extra.grossMinor ?? 120_000;
  const costs = extra.sellingCostsMinor ?? 2_000;
  return command(
    'asset.sellPart',
    {
      assetId: ASSET,
      saleId: extra.saleId ?? PART1,
      basisPointsSold: extra.basisPointsSold ?? 2_500,
      heldBasisPoints: extra.heldBasisPoints ?? 10_000,
      sale: {
        walletId: BANK,
        movementId: extra.movementId ?? PART1_MOVE,
        amountMinor: gross - costs,
      },
      grossMinor: gross,
      sellingCostsMinor: costs,
      note: null,
      ...on(extra.date ?? '2026-11-10'),
    },
    { expectedVersion: version, ...(extra.key ? { key: extra.key } : {}) },
  );
};

const setDetails = (
  version: number,
  details: Partial<{
    totalCostMinor: number | null;
    historicalCostMinor: number | null;
    depreciation: unknown;
  }>,
) =>
  command(
    'asset.setDetails',
    {
      assetId: ASSET,
      totalCostMinor: null,
      historicalCostMinor: null,
      depreciation: null,
      ...details,
    } as never,
    { expectedVersion: version },
  );

/** Acquired without cash, then its known cost set (two commands; the second posts nothing). */
const ownedWithCost = (historicalCostMinor: number) =>
  apply(apply(start(), acquire({ cash: null })), setDetails(0, { historicalCostMinor }));

const assetOf = (s: LedgerState): Asset => s.assets.get(ASSET)!;
const balance = (s: LedgerState, id: string) => walletBalance(s.entries, id);

const ownRow = (date: string, n: number, basisPoints: number, personId?: string) =>
  ({
    id: uuid(0x900 + n),
    ownerId: OWNER,
    createdAt: `2026-11-0${n}T00:00:00.000Z`,
    updatedAt: ISSUED_AT,
    schemaVersion: personId ? 2 : 1,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
    assetId: ASSET,
    date,
    basisPoints,
    ...(personId ? { personId } : {}),
    note: null,
  }) as AssetOwnership;

const valuation = (date: string, n: number, valueMinor: number) =>
  ({
    id: uuid(0xa00 + n),
    ownerId: OWNER,
    createdAt: `2026-11-0${n}T00:00:00.000Z`,
    updatedAt: ISSUED_AT,
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
    assetId: ASSET,
    date,
    valueMinor,
    note: null,
  }) as AssetValuation;

describe('cost basis (F1, ADR-029)', () => {
  it('bought with cash: the cash paid is the cost; a historical cost is refused', () => {
    const s = apply(start(), acquire());
    expect(costBasisOf(assetOf(s))).toEqual({ known: true, costMinor: 300_000 });
    expect(rejection(s, setDetails(0, { historicalCostMinor: 1 }))).toBe('asset:historicalCost');
  });

  it('owned or received: known, explicit zero or unknown, and nothing posts', () => {
    const before = start();
    const known = ownedWithCost(250_000);
    expect(known.entries).toHaveLength(before.entries.length);
    expect(costBasisOf(assetOf(known))).toEqual({ known: true, costMinor: 250_000 });
    const zero = ownedWithCost(0);
    expect(costBasisOf(assetOf(zero))).toEqual({ known: true, costMinor: 0 });
    const unknown = apply(start(), acquire({ cash: null }));
    expect(costBasisOf(assetOf(unknown))).toEqual({ known: false });
  });

  it('details post nothing; a save with nothing new does nothing; annotate keeps them', () => {
    const s = ownedWithCost(0);
    expect(assetOf(s)).toMatchObject({ historicalCostMinor: 0, version: 1 });
    const again = applyLedgerCommand(s, setDetails(1, { historicalCostMinor: 0 }), ids);
    expect(again.outcome.ok).toBe(true);
    expect(assetOf(again.state).version).toBe(1);
    const cleared = apply(s, setDetails(1, { historicalCostMinor: null }));
    expect(costBasisOf(assetOf(cleared))).toEqual({ known: false });
    const kept = apply(
      s,
      command(
        'asset.annotate',
        {
          assetId: ASSET,
          name: 'Land',
          kind: 'land',
          valueMinor: 900_000,
          ownershipBasisPoints: 10_000,
          note: 'Inherited',
        } as never,
        { expectedVersion: 1 },
      ),
    );
    expect(assetOf(kept)).toMatchObject({ historicalCostMinor: 0, note: 'Inherited' });
    expect(kept.entries).toHaveLength(s.entries.length);
  });

  it('a revise that adds cash drops the historical cost: the cash is the cost now', () => {
    const s = ownedWithCost(5);
    const revised = apply(
      s,
      command(
        'asset.revise',
        {
          assetId: ASSET,
          cash: { walletId: CASH, movementId: BUY, amountMinor: 300_000 },
          ...WHEN,
        },
        { expectedVersion: 1 },
      ),
    );
    expect(assetOf(revised)).toMatchObject({ paidMinor: 300_000, historicalCostMinor: null });
  });
});

describe('part sales (F2, ADR-029)', () => {
  it('posts the net proceeds as ASSET_SELL, never income, and keeps the sale on the asset', () => {
    const s0 = apply(start(), acquire());
    const s = apply(s0, sellPart(0));
    expect(balance(s, BANK) - balance(s0, BANK)).toBe(118_000);
    expect(s.movements.get(PART1_MOVE)).toMatchObject({
      purpose: 'ASSET_SELL',
      amountMinor: 118_000,
      subject: { type: 'asset', id: ASSET },
    });
    expect(assetOf(s)).toMatchObject({ schemaVersion: 2, version: 1, disposal: null });
    expect(assetOf(s).partSales).toHaveLength(1);
    expect([...s.transactions.values()]).toHaveLength(0);
    const flow = cashFlow({
      entries: s.entries,
      walletIds: new Set([BANK]),
      currency: 'SAR',
      period: { from: '2026-11-01', to: '2026-11-30' },
    });
    expect(flow.classes.capitalAsset).toBe(118_000);
    expect(flow.classes.operating).toBe(0);
  });

  it('allocates cost by share, keeps the rest, and the last sale takes all that is left', () => {
    // 300,000 paid for 100%. Sell 25% for 118,000 net: cost 75,000, gain 43,000.
    let s = apply(apply(start(), acquire()), sellPart(0));
    // Then sell 1/3 of the remaining 75% (25 points of 75): cost 75,000 of the 225,000 left.
    s = apply(
      s,
      sellPart(1, {
        saleId: PART2,
        movementId: PART2_MOVE,
        basisPointsSold: 2_500,
        heldBasisPoints: 7_500,
        grossMinor: 70_000,
        sellingCostsMinor: 0,
        date: '2026-11-15',
      }),
    );
    const figures = assetFigures(assetOf(s), [], [], '2026-11-30');
    expect(figures.basisPoints).toBe(5_000);
    expect(figures.partSales.map((r) => [r.costRemovedMinor, r.gainMinor])).toEqual([
      [75_000, 43_000],
      [75_000, -5_000],
    ]);
    expect(figures.remainingCostMinor).toBe(150_000);
    // The rest sold in full: it takes the 150,000 left, so the cost is used exactly once.
    s = apply(s, {
      ...command(
        'asset.sellAll',
        {
          assetId: ASSET,
          sale: { walletId: BANK, movementId: SELL, amountMinor: 160_000 },
          grossMinor: 165_000,
          sellingCostsMinor: 5_000,
          note: null,
          ...on('2026-11-20'),
        },
        { expectedVersion: 2 },
      ),
    });
    const sold = assetFigures(assetOf(s), [], [], '2026-12-01');
    expect(sold.gainMinor).toBe(10_000);
    expect(sold.realizedGainMinor).toBe(43_000 - 5_000 + 10_000);
    // Proceeds count once: the three ASSET_SELL movements, nothing else.
    expect(balance(s, BANK)).toBe(118_000 + 70_000 + 160_000);
  });

  it('rounds a cost share half away from zero', () => {
    // 1,000 paid, sell 1/3 (3,333 of 10,000): 333.3 → 333.
    let s = apply(
      start(),
      acquire({ cash: { walletId: CASH, movementId: BUY, amountMinor: 1_000 } }),
    );
    s = apply(s, sellPart(0, { basisPointsSold: 3_333, grossMinor: 500, sellingCostsMinor: 0 }));
    expect(assetFigures(assetOf(s), [], [], '2026-11-30').partSales[0]?.costRemovedMinor).toBe(333);
    // 1,000 × 1,500 / 10,000 = 150 exactly; 1,000 × 1,005 / 10,000 = 100.5 → 101.
    let t = apply(
      start(),
      acquire({ cash: { walletId: CASH, movementId: BUY, amountMinor: 1_000 } }),
    );
    t = apply(t, sellPart(0, { basisPointsSold: 1_005, grossMinor: 500, sellingCostsMinor: 0 }));
    expect(assetFigures(assetOf(t), [], [], '2026-11-30').partSales[0]?.costRemovedMinor).toBe(101);
  });

  it('unknown cost: no gain ("Cost basis unavailable"); a known zero cost gives the net', () => {
    const unknown = apply(apply(start(), acquire({ cash: null })), sellPart(0));
    const u = assetFigures(assetOf(unknown), [], [], '2026-11-30');
    expect(u.partSales[0]).toMatchObject({ costRemovedMinor: null, gainMinor: null });
    expect(u.realizedGainMinor).toBeNull();
    expect(u.unrealizedGainMinor).toBeNull();
    const zero = apply(ownedWithCost(0), sellPart(1));
    const z = assetFigures(assetOf(zero), [], [], '2026-11-30');
    expect(z.partSales[0]).toMatchObject({ costRemovedMinor: 0, gainMinor: 118_000 });
    expect(z.realizedGainMinor).toBe(118_000);
  });

  // Selling all of the share as a part sale, and a net that is not gross less costs, are refused
  // by the command schema (contracts.test.ts).
  it('refuses selling more than the share held, and a sale before acquisition', () => {
    const s = apply(start(), acquire());
    expect(rejection(s, sellPart(0, { date: '2026-10-01' }))).toBe('asset:beforeAcquired');
    // Past what the device saw as held, the domain refuses it too.
    expect(
      rejection(s, { ...sellPart(0), payload: { ...sellPart(0).payload, heldBasisPoints: 2_500 } }),
    ).toBe('asset:soldTooMuch');
  });

  it('a retry posts nothing more; undo voids the movement and keeps the sale', () => {
    const s0 = apply(start(), acquire());
    const key = uuid(0x7fe);
    const once = apply(s0, sellPart(0, { key }));
    const retried = applyLedgerCommand(once, sellPart(0, { key }), ids);
    expect(retried.outcome.ok).toBe(true);
    expect(retried.state.entries).toHaveLength(once.entries.length);
    const undone = apply(
      once,
      command(
        'asset.undoPartSale',
        { assetId: ASSET, saleId: PART1 },
        {
          expectedVersion: 1,
        },
      ),
    );
    expect(balance(undone, BANK)).toBe(balance(s0, BANK));
    expect(undone.movements.get(PART1_MOVE)?.status).toBe('void');
    expect(assetOf(undone).partSales?.[0]?.undoneAt).not.toBeNull();
    expect(assetFigures(assetOf(undone), [], [], '2026-11-30').basisPoints).toBe(10_000);
  });

  it('locks what a part sale depends on: share at acquisition, later acquisition date, delete', () => {
    const s = apply(ownedWithCost(10), sellPart(1));
    const annotate = command(
      'asset.annotate',
      {
        assetId: ASSET,
        name: 'Land',
        kind: 'land',
        valueMinor: 900_000,
        ownershipBasisPoints: 5_000,
        note: null,
      } as never,
      { expectedVersion: 2 },
    );
    expect(rejection(s, annotate)).toBe('asset:partSold');
    const revise = command(
      'asset.revise',
      { assetId: ASSET, cash: null, ...on('2026-11-12') },
      { expectedVersion: 2 },
    );
    expect(rejection(s, revise)).toBe('asset:partSaleBefore');
    const voidIt = command('asset.void', { assetId: ASSET }, { expectedVersion: 2 });
    expect(rejection(s, voidIt)).toBe('asset:hasCash');
    const disposeEarlier = command(
      'asset.dispose',
      { assetId: ASSET, kind: 'closed', sale: null, note: null, ...on('2026-11-05') } as never,
      { expectedVersion: 2 },
    );
    expect(rejection(s, disposeEarlier)).toBe('asset:beforePartSale');
  });

  it('a full sale records gross and selling costs; the movement is the net', () => {
    const s0 = apply(start(), acquire());
    const sell = (net: number) =>
      command(
        'asset.sellAll',
        {
          assetId: ASSET,
          sale: { walletId: BANK, movementId: SELL, amountMinor: net },
          grossMinor: 400_000,
          sellingCostsMinor: 10_000,
          note: null,
          ...on('2026-11-20'),
        },
        { expectedVersion: 0 },
      );
    const s = apply(s0, sell(390_000));
    expect(assetOf(s).schemaVersion).toBe(2);
    expect(assetOf(s).disposal).toMatchObject({
      proceedsMinor: 390_000,
      grossMinor: 400_000,
      sellingCostsMinor: 10_000,
    });
    expect(assetFigures(assetOf(s), [], [], '2026-12-01').gainMinor).toBe(90_000);
  });
});

describe('ownership history and co-owners (ADR-029)', () => {
  it('a part sale and later rows compose by date; co-owners are kept apart', () => {
    const s = apply(apply(start(), acquire()), sellPart(0));
    const asset = assetOf(s);
    const rows = [ownRow('2026-11-12', 2, 6_000), ownRow('2026-11-12', 3, 2_000, PERSON)];
    expect(ownershipOn(asset, rows, '2026-11-09')).toBe(10_000);
    expect(ownershipOn(asset, rows, '2026-11-10')).toBe(7_500);
    expect(ownershipOn(asset, rows, '2026-11-12')).toBe(6_000);
    const figures = assetFigures(asset, [], rows, '2026-11-30');
    expect(figures.coOwners.get(PERSON)).toBe(2_000);
    expect(figures.ownershipProblem).toBeNull();
  });

  it('flags a history whose shares exceed 100% or a sale above the share held', () => {
    const asset = assetOf(apply(start(), acquire()));
    expect(ownershipProblem(asset, [ownRow('2026-11-02', 1, 1, PERSON)])).toBe('overAllocated');
    expect(
      ownershipProblem(asset, [
        ownRow('2026-11-02', 1, 6_000),
        ownRow('2026-11-03', 2, 4_000, PERSON),
      ]),
    ).toBeNull();
    // A co-owner's row of 0 ends their share.
    expect(
      ownershipProblem(asset, [
        ownRow('2026-11-02', 1, 6_000),
        ownRow('2026-11-03', 2, 4_000, PERSON),
        ownRow('2026-11-04', 3, 0, PERSON),
        ownRow('2026-11-05', 4, 10_000),
      ]),
    ).toBeNull();
    const sold = assetOf(apply(apply(start(), acquire()), sellPart(0)));
    expect(ownershipProblem(sold, [ownRow('2026-11-05', 1, 2_000)])).toBe('soldMoreThanHeld');
  });
});

describe('depreciation and valuations (F3, ADR-029)', () => {
  const plan = {
    method: 'straightLine',
    startDate: '2026-01-15',
    lifeMonths: 60,
    residualMinor: 0,
  };

  it('falls by whole months to the residual and never below it', () => {
    const asset = { valueMinor: 60_000, depreciation: { ...plan, residualMinor: 6_000 } } as Asset;
    expect(depreciatedValueOn(asset, '2026-01-14')).toBe(60_000);
    expect(depreciatedValueOn(asset, '2026-02-14')).toBe(60_000);
    expect(depreciatedValueOn(asset, '2026-02-15')).toBe(59_100);
    expect(depreciatedValueOn(asset, '2031-01-15')).toBe(6_000);
    expect(depreciatedValueOn(asset, '2040-01-01')).toBe(6_000);
    expect(depreciatedValueOn({ valueMinor: 100, depreciation: null }, '2030-01-01')).toBeNull();
  });

  it('a valuation on or after the start supersedes the estimate; both stay visible', () => {
    const s = apply(
      apply(
        start(),
        acquire({
          valueMinor: 60_000,
          cash: { walletId: CASH, movementId: BUY, amountMinor: 60_000 },
          ...on('2026-11-01'),
        }),
      ),
      setDetails(0, { depreciation: { ...plan, startDate: '2026-11-01' } }),
    );
    const asset = assetOf(s);
    const before = assetFigures(asset, [valuation('2026-10-30', 1, 99_000)], [], '2027-11-01');
    expect(before).toMatchObject({
      valuedBy: 'depreciation',
      valueMinor: 48_000,
      depreciatedValueMinor: 48_000,
      depreciationMinor: 12_000,
      valuationMinor: 99_000,
    });
    const after = assetFigures(asset, [valuation('2027-06-01', 2, 55_000)], [], '2027-11-01');
    expect(after).toMatchObject({
      valuedBy: 'valuation',
      valueMinor: 55_000,
      depreciatedValueMinor: 48_000,
      unrealizedGainMinor: 55_000 - 60_000,
    });
  });

  it('depreciation posts nothing and a residual above the value is refused', () => {
    const owned = apply(start(), acquire({ cash: null }));
    const s = apply(owned, setDetails(0, { depreciation: { ...plan, residualMinor: 900_000 } }));
    expect(s.entries).toHaveLength(owned.entries.length);
    expect(
      rejection(owned, setDetails(0, { depreciation: { ...plan, residualMinor: 900_001 } })),
    ).toBe('asset:residual');
    const lower = command(
      'asset.annotate',
      {
        assetId: ASSET,
        name: 'Land',
        kind: 'land',
        valueMinor: 899_999,
        ownershipBasisPoints: 10_000,
        note: null,
      } as never,
      { expectedVersion: 1 },
    );
    expect(rejection(s, lower)).toBe('asset:residual');
  });
});

describe('as of a date (EP-059, S23)', () => {
  it('uses only the share, part sales, valuations and disposal of that date', () => {
    let s = apply(apply(start(), acquire()), sellPart(0));
    s = apply(
      s,
      command(
        'asset.sellAll',
        {
          assetId: ASSET,
          sale: { walletId: BANK, movementId: SELL, amountMinor: 390_000 },
          grossMinor: 400_000,
          sellingCostsMinor: 10_000,
          note: null,
          ...on('2026-11-20'),
        },
        { expectedVersion: 1 },
      ),
    );
    const asset = assetOf(s);
    const valuations = [
      valuation('2026-11-15', 1, 1_000_000),
      valuation('2026-12-01', 2, 5_000_000),
    ];
    const figuresOn = (date: string) => {
      const then = assetAsOf(asset, date);
      return then === null ? null : assetFigures(then, valuations, [], date);
    };
    expect(figuresOn('2026-10-31')).toBeNull();
    expect(figuresOn('2026-11-05')).toMatchObject({
      state: 'active',
      basisPoints: 10_000,
      shareMinor: 900_000,
      remainingCostMinor: 300_000,
      unrealizedGainMinor: 600_000,
      realizedGainMinor: null,
    });
    // After the 25% part sale (cost 75,000, net 118,000): the share and cost left of that date.
    expect(figuresOn('2026-11-12')).toMatchObject({
      basisPoints: 7_500,
      shareMinor: 675_000,
      remainingCostMinor: 225_000,
      unrealizedGainMinor: 450_000,
      realizedGainMinor: 43_000,
    });
    // The valuation of 15 November applies; the one of 1 December is not used yet.
    expect(figuresOn('2026-11-16')).toMatchObject({
      valueMinor: 1_000_000,
      shareMinor: 750_000,
      unrealizedGainMinor: 525_000,
    });
    // Sold on 20 November: no longer held, its gain realized.
    expect(figuresOn('2026-11-25')).toMatchObject({
      state: 'sold',
      unrealizedGainMinor: null,
      realizedGainMinor: 43_000 + 390_000 - 225_000,
    });
    expect(assetAsOf(asset, '2026-12-31')).toBe(asset);
  });
});
