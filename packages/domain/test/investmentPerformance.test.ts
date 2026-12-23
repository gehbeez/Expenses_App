// EP-060 (Release 2 plan, D5): performance by month uses only what was recorded up to each date,
// never a later price; a missing price is never zero; gains are simple, over cost.
import { describe, expect, it } from 'vitest';
import type { HoldingPrice, LedgerCommand } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  emptyLedger,
  gainBasisPoints,
  investmentPerformance,
  type CostedWallet,
  type LedgerState,
  type PerformanceDate,
} from '../src/index.ts';
import {
  DEVICE,
  ISSUED_AT,
  OWNER,
  command,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const CASH = uuid(1);
const GOLD = uuid(0x800);
const ids = sequentialIds(0x500000);
let n = 0x900;

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result.state;
}

const on = (date: string) => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});

const trade = (side: 'buy' | 'sell', grams: string, amountMinor: number, date: string) =>
  command(`holding.${side}`, {
    holdingId: GOLD,
    tradeId: uuid(n++),
    grams,
    enteredWeight: grams,
    enteredUnit: 'g',
    cash: { walletId: CASH, movementId: uuid(n++), amountMinor },
    conversion: null,
    note: null,
    ...(side === 'buy'
      ? {
          // The first purchase makes the holding.
          holding:
            n === 0x902
              ? {
                  name: null,
                  form: 'bar',
                  purity: { kind: 'karat', karat: 24 },
                  currency: 'SAR',
                  note: null,
                }
              : null,
          purchase: { priceMinor: amountMinor, makingChargesMinor: 0, taxMinor: 0, feesMinor: 0 },
        }
      : { sale: { grossMinor: amountMinor, sellingCostsMinor: 0 } }),
    ...on(date),
  } as never);

const price = (k: number, date: string, priceMinor: number): HoldingPrice => ({
  id: uuid(0xb00 + k),
  ownerId: OWNER,
  createdAt: ISSUED_AT,
  updatedAt: ISSUED_AT,
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
  kind: 'gold',
  form: 'bar',
  purity: { kind: 'karat', karat: 24 },
  unit: 'g',
  currency: 'SAR',
  priceMinor,
  date,
  note: null,
});

const dates = (...days: string[]): PerformanceDate[] =>
  days.map((asOf) => ({ asOf, endInstant: `${asOf}T21:00:00.000Z` }));

describe('investment performance by month (EP-060, D5)', () => {
  // 10 g for 2,500 on 5 Oct; 4 g sold for 1,200 on 10 Nov (cost removed 1,000, gain 200).
  let s = apply(emptyLedger([wallet(1, 'SAR')]), opening(1, 1_000_000));
  s = apply(s, trade('buy', '10', 250_000, '2026-10-05'));
  s = apply(s, trade('sell', '4', 120_000, '2026-11-10'));
  const base = {
    holdings: [...s.holdings.values()],
    trades: [...s.holdingTrades.values()],
    wallets: [] as CostedWallet[],
    flows: [],
    transfers: [],
  };

  it('values each month at the price of its date and counts a month with no price as missing', () => {
    const prices = [price(1, '2026-10-20', 26_000), price(2, '2026-12-15', 30_000)];
    const { gold } = investmentPerformance({
      ...base,
      prices,
      dates: dates('2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31'),
    });
    // September has no trade yet: no point.
    expect(gold.map((p) => p.asOf)).toEqual(['2026-10-31', '2026-11-30', '2026-12-31']);
    const [oct, nov, dec] = gold;
    expect(oct).toMatchObject({
      count: 1,
      valued: 1,
      remainingCostMinor: 250_000,
      valueMinor: 260_000, // 10 g at 260.00 (20 Oct)
      unrealizedGainMinor: 10_000,
      realizedGainMinor: 0,
    });
    // November: 6 g left at cost 1,500, still the October price (never December's).
    expect(nov).toMatchObject({
      remainingCostMinor: 150_000,
      valueMinor: 156_000,
      unrealizedGainMinor: 6_000,
      realizedGainMinor: 20_000,
    });
    expect(dec).toMatchObject({ valueMinor: 180_000, unrealizedGainMinor: 30_000 });
    expect(gainBasisPoints(dec!.unrealizedGainMinor, dec!.valuedCostMinor)).toBe(2_000); // 20%

    const unpriced = investmentPerformance({ ...base, prices: [], dates: dates('2026-10-31') });
    expect(unpriced.gold[0]).toMatchObject({
      count: 1,
      valued: 0,
      remainingCostMinor: 250_000,
      valueMinor: 0,
      valuedCostMinor: 0,
    });
  });

  it('tracks an investment wallet only while its period was open, with no past value', () => {
    const broker: CostedWallet = {
      id: uuid(4),
      currency: 'USD',
      investmentPeriods: [
        {
          id: uuid(0x400),
          startedAt: '2026-10-15T00:00:00.000Z',
          endedAt: '2026-11-20T00:00:00.000Z',
          costCurrency: 'SAR',
          openingCostMinor: 375_000,
        },
      ],
    };
    const flows = [
      {
        walletId: broker.id,
        sourceId: uuid(0x401),
        occurredAt: '2026-10-01T09:00:00.000Z',
        deltaMinor: 100_000,
      },
    ];
    const { wallets } = investmentPerformance({
      ...base,
      prices: [],
      wallets: [broker],
      flows,
      dates: dates('2026-10-10', '2026-10-31', '2026-11-30'),
    });
    expect(wallets.map((p) => [p.asOf, p.count, p.costMinor])).toEqual([
      ['2026-10-31', 1, 375_000],
      ['2026-11-30', 0, 0],
    ]);
    expect(wallets.every((p) => !('valueMinor' in p))).toBe(true);
  });

  it('gives no gain ratio without a cost above zero', () => {
    expect(gainBasisPoints(100, 0)).toBeNull();
    expect(gainBasisPoints(-250, 1_000)).toBe(-2_500);
  });
});
