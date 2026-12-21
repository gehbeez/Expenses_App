// EP-043 core (Batch 13 PR C): investment wallet costing (ADR-031; owner 2026-12-21, Q1 and Q2).
import { describe, expect, it } from 'vitest';
import type { InvestmentPeriod } from '@expense-planner/contracts';
import {
  investmentCosting,
  type CostedWallet,
  type FlowTransfer,
  type WalletFlow,
} from '../src/index.ts';
import { uuid } from './ledgerFixtures.ts';

const SAR = uuid(1);
const USD = uuid(2);
const USD2 = uuid(3);
const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T09:00:00.000Z`;

const period = (
  id: number,
  startDay: number,
  openingCostMinor: number | null,
  endDay: number | null = null,
  costCurrency: 'SAR' | 'EUR' = 'SAR',
): InvestmentPeriod => ({
  id: uuid(0x500 + id),
  startedAt: `2026-11-${String(startDay).padStart(2, '0')}T12:00:00.000Z`,
  endedAt: endDay === null ? null : `2026-11-${String(endDay).padStart(2, '0')}T12:00:00.000Z`,
  costCurrency,
  openingCostMinor,
});

let n = 0x1000;
const flow = (
  walletId: string,
  day: number,
  deltaMinor: number,
  sourceId = uuid(n++),
): WalletFlow => ({
  walletId,
  sourceId,
  occurredAt: at(day),
  deltaMinor,
});

/** A transfer as its two flows and the pair. */
function transfer(
  from: string,
  to: string,
  day: number,
  leaving: number,
  arriving: number,
): { flows: WalletFlow[]; transfer: FlowTransfer } {
  const id = uuid(n++);
  return {
    flows: [flow(from, day, -leaving, id), flow(to, day, arriving, id)],
    transfer: {
      id,
      sourceWalletId: from,
      destinationWalletId: to,
      sourceAmountMinor: leaving,
      destinationAmountMinor: arriving,
    },
  };
}

function run(wallets: CostedWallet[], flows: WalletFlow[], transfers: FlowTransfer[]) {
  return investmentCosting({ wallets, flows, transfers });
}

const sar: CostedWallet = { id: SAR, currency: 'SAR' };

describe('opening balance (Q1, Q2)', () => {
  it('unknown cost stays uncosted and is never read as zero', () => {
    const usd: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 2, null)] };
    const [f] = run([sar, usd], [flow(USD, 1, 100_000)], []).get(USD)!;
    expect(f).toMatchObject({
      openingMinor: 100_000,
      openingCostMinor: null,
      costedMinor: 0,
      uncostedMinor: 100_000,
      costMinor: 0,
    });
  });

  it('an explicit zero cost is a known cost', () => {
    const usd: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 2, 0)] };
    const [f] = run([sar, usd], [flow(USD, 1, 100_000)], []).get(USD)!;
    expect(f).toMatchObject({
      openingCostMinor: 0,
      costedMinor: 100_000,
      uncostedMinor: 0,
      costMinor: 0,
    });
  });

  it('includes a back-dated entry in the opening balance', () => {
    const usd: CostedWallet = {
      id: USD,
      currency: 'USD',
      investmentPeriods: [period(1, 10, 375_000)],
    };
    const [f] = run([sar, usd], [flow(USD, 1, 60_000), flow(USD, 9, 40_000)], []).get(USD)!;
    expect(f).toMatchObject({ openingMinor: 100_000, costedMinor: 100_000, costMinor: 375_000 });
  });
});

describe('purchases and sales through the cost currency (ADR-031)', () => {
  it('a transfer from the cost currency is a purchase at what left', () => {
    const usd: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 1, null)] };
    const buy = transfer(SAR, USD, 3, 375_000, 100_000);
    const [f] = run([sar, usd], buy.flows, [buy.transfer]).get(USD)!;
    expect(f).toMatchObject({ costedMinor: 100_000, uncostedMinor: 0, costMinor: 375_000 });
  });

  it('a sale with known and unknown parts is split in proportion; the gain covers the known part only', () => {
    const usd: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 2, null)] };
    const buy = transfer(SAR, USD, 3, 375_000, 100_000);
    const sale = transfer(USD, SAR, 4, 100_000, 400_000);
    const f = run(
      [sar, usd],
      [flow(USD, 1, 100_000), ...buy.flows, ...sale.flows],
      [buy.transfer, sale.transfer],
    ).get(USD)![0]!;
    // 2,000 held, half costed: 500 costed (cost 1,875) and 500 uncosted leave.
    expect(f.costedMinor).toBe(50_000);
    expect(f.uncostedMinor).toBe(50_000);
    expect(f.costMinor).toBe(187_500);
    // Proceeds of the known part: 4,000 × 500 / 1,000 = 2,000, less cost 1,875.
    expect(f.realizedGainMinor).toBe(12_500);
    expect(f.incompleteGains).toBe(true);
  });

  it('a sale of fully costed quantity is complete, and the last sale clears all cost', () => {
    const usd: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 1, null)] };
    const buy = transfer(SAR, USD, 3, 375_000, 100_000);
    const sale = transfer(USD, SAR, 4, 100_000, 380_000);
    const [f] = run([sar, usd], [...buy.flows, ...sale.flows], [buy.transfer, sale.transfer]).get(
      USD,
    )!;
    expect(f).toMatchObject({
      costedMinor: 0,
      uncostedMinor: 0,
      costMinor: 0,
      realizedGainMinor: 5_000,
      incompleteGains: false,
    });
  });
});

describe('other money in and out', () => {
  it('money in from elsewhere is uncosted; money out removes in proportion with no gain', () => {
    const usd: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 1, null)] };
    const buy = transfer(SAR, USD, 3, 375_000, 100_000);
    const [f] = run(
      [sar, usd],
      [...buy.flows, flow(USD, 4, 100_000), flow(USD, 5, -50_000)],
      [buy.transfer],
    ).get(USD)!;
    expect(f).toMatchObject({
      costedMinor: 75_000,
      uncostedMinor: 75_000,
      costMinor: 281_250,
      realizedGainMinor: 0,
      incompleteGains: false,
    });
  });

  it('never goes below zero', () => {
    const usd: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 2, 100)] };
    const [f] = run([sar, usd], [flow(USD, 1, 10_000), flow(USD, 3, -50_000)], []).get(USD)!;
    expect(f).toMatchObject({ costedMinor: 0, uncostedMinor: 0, costMinor: 0 });
  });
});

describe('transfers between investment wallets', () => {
  it('carries cost in one currency and cost currency, making no gain', () => {
    const a: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 1, null)] };
    const b: CostedWallet = { id: USD2, currency: 'USD', investmentPeriods: [period(2, 1, null)] };
    const buy = transfer(SAR, USD, 3, 375_000, 100_000);
    const move = transfer(USD, USD2, 4, 40_000, 40_000);
    const result = run([sar, a, b], [...buy.flows, ...move.flows], [buy.transfer, move.transfer]);
    expect(result.get(USD)![0]).toMatchObject({
      costedMinor: 60_000,
      costMinor: 225_000,
      realizedGainMinor: 0,
    });
    expect(result.get(USD2)![0]).toMatchObject({
      costedMinor: 40_000,
      uncostedMinor: 0,
      costMinor: 150_000,
      realizedGainMinor: 0,
    });
  });

  it('arrives uncosted when the cost currencies differ (no historical rate)', () => {
    const a: CostedWallet = { id: USD, currency: 'USD', investmentPeriods: [period(1, 1, null)] };
    const b: CostedWallet = {
      id: USD2,
      currency: 'USD',
      investmentPeriods: [period(2, 1, null, null, 'EUR')],
    };
    const buy = transfer(SAR, USD, 3, 375_000, 100_000);
    const move = transfer(USD, USD2, 4, 40_000, 40_000);
    const result = run([sar, a, b], [...buy.flows, ...move.flows], [buy.transfer, move.transfer]);
    expect(result.get(USD2)![0]).toMatchObject({
      costedMinor: 0,
      uncostedMinor: 40_000,
      costMinor: 0,
    });
  });
});

describe('tracking off and on again (Q2)', () => {
  it('keeps the first period and starts a separate one, never combined', () => {
    const usd: CostedWallet = {
      id: USD,
      currency: 'USD',
      investmentPeriods: [period(1, 1, null, 5), period(2, 8, null)],
    };
    const buy = transfer(SAR, USD, 3, 375_000, 100_000);
    const between = transfer(SAR, USD, 6, 380_000, 100_000);
    const later = transfer(SAR, USD, 9, 390_000, 100_000);
    const [first, second] = run(
      [sar, usd],
      [...buy.flows, ...between.flows, ...later.flows],
      [buy.transfer, between.transfer, later.transfer],
    ).get(USD)!;
    expect(first).toMatchObject({ costedMinor: 100_000, costMinor: 375_000 });
    // Untracked between the periods: that money is in the second period's opening, of unknown cost.
    expect(second).toMatchObject({
      openingMinor: 200_000,
      uncostedMinor: 200_000,
      costedMinor: 100_000,
      costMinor: 390_000,
    });
  });
});
