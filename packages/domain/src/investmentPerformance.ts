// EP-060 (S24; Release 2 plan, D5): investment performance by month, worked out on read from dated
// records only: trades and prices for gold (ADR-023, ADR-031), ledger flows and tracking periods
// for investment wallets. Nothing is stored (EP-037). Each point uses what was recorded up to its
// own date: a later price never values an earlier month, and a missing price is never zero.
// Gains are simple gains over cost, never annualized. Investment wallets have no value in past
// months, as ADR-038 rates keep no history; their cost and realized gains are shown instead.
import type {
  CurrencyCode,
  Holding,
  HoldingPrice,
  HoldingTrade,
  LocalDate,
  MinorAmount,
} from '@expense-planner/contracts';
import { holdingPosition, isOversold, liveTrades, priceFor, valueAtPrice } from './holdings.ts';
import {
  investmentCosting,
  type CostedWallet,
  type FlowTransfer,
  type WalletFlow,
} from './investments.ts';

/** A point of the history: the local date and the first instant after it in the profile's zone. */
export interface PerformanceDate {
  asOf: LocalDate;
  endInstant: string;
}

export interface GoldPerformancePoint {
  asOf: LocalDate;
  currency: CurrencyCode;
  /** Holdings with something held on the date, and of those the ones with a price then. */
  count: number;
  valued: number;
  remainingCostMinor: MinorAmount;
  /** Remaining cost of the valued holdings only, the base of their unrealized gain. */
  valuedCostMinor: MinorAmount;
  valueMinor: MinorAmount;
  unrealizedGainMinor: MinorAmount;
  /** Realized gains of every sale dated up to the date. */
  realizedGainMinor: MinorAmount;
  /** Holdings whose trades up to the date sell more than is held (review): left out. */
  withheld: number;
}

export interface WalletPerformancePoint {
  asOf: LocalDate;
  costCurrency: CurrencyCode;
  /** Wallets tracked on the date. */
  count: number;
  /** Cost of the known-cost quantity held on the date. */
  costMinor: MinorAmount;
  /** Realized gains of every period, up to the date. */
  realizedGainMinor: MinorAmount;
  /** Wallets holding money of unknown cost on the date; no total reads it as zero. */
  uncosted: number;
  incompleteGains: boolean;
}

export interface PerformanceInput {
  holdings: readonly Holding[];
  trades: readonly HoldingTrade[];
  prices: readonly HoldingPrice[];
  wallets: readonly CostedWallet[];
  flows: readonly WalletFlow[];
  transfers: readonly FlowTransfer[];
  dates: readonly PerformanceDate[];
}

export interface InvestmentPerformance {
  gold: GoldPerformancePoint[];
  wallets: WalletPerformancePoint[];
}

function goldAt(input: PerformanceInput, asOf: LocalDate): GoldPerformancePoint[] {
  const out = new Map<CurrencyCode, GoldPerformancePoint>();
  const prices = input.prices.filter((p) => p.deletedAt === null);
  for (const holding of input.holdings) {
    if (holding.deletedAt !== null || holding.status === 'void') continue;
    const own = liveTrades(input.trades).filter(
      (t) => t.holdingId === holding.id && t.occurredLocalDate <= asOf,
    );
    if (own.length === 0) continue;
    const point = out.get(holding.currency) ?? {
      asOf,
      currency: holding.currency,
      count: 0,
      valued: 0,
      remainingCostMinor: 0,
      valuedCostMinor: 0,
      valueMinor: 0,
      unrealizedGainMinor: 0,
      realizedGainMinor: 0,
      withheld: 0,
    };
    out.set(holding.currency, point);
    const position = holdingPosition(own);
    if (isOversold(position)) {
      point.withheld += 1;
      continue;
    }
    point.realizedGainMinor += position.realizedGainMinor;
    if (position.heldUnits === 0n) continue;
    point.count += 1;
    point.remainingCostMinor += position.remainingCostMinor;
    const price = priceFor(holding, prices, asOf);
    if (price === null) continue;
    const value = valueAtPrice(position.heldUnits, price);
    point.valued += 1;
    point.valuedCostMinor += position.remainingCostMinor;
    point.valueMinor += value;
    point.unrealizedGainMinor += value - position.remainingCostMinor;
  }
  return [...out.values()];
}

function walletsAt(input: PerformanceInput, date: PerformanceDate): WalletPerformancePoint[] {
  // The wallets as they were tracked on the date: periods started by then, and a period ended
  // later still open then.
  const wallets = input.wallets.map((w) => ({
    ...w,
    investmentPeriods: (w.investmentPeriods ?? [])
      .filter((p) => p.startedAt < date.endInstant)
      .map((p) =>
        p.endedAt !== null && p.endedAt >= date.endInstant ? { ...p, endedAt: null } : p,
      ),
  }));
  const costing = investmentCosting({
    wallets,
    flows: input.flows.filter((f) => f.occurredAt < date.endInstant),
    transfers: input.transfers,
  });
  const out = new Map<CurrencyCode, WalletPerformancePoint>();
  for (const periods of costing.values()) {
    for (const period of periods) {
      const point = out.get(period.costCurrency) ?? {
        asOf: date.asOf,
        costCurrency: period.costCurrency,
        count: 0,
        costMinor: 0,
        realizedGainMinor: 0,
        uncosted: 0,
        incompleteGains: false,
      };
      out.set(period.costCurrency, point);
      point.realizedGainMinor += period.realizedGainMinor;
      point.incompleteGains ||= period.incompleteGains;
      if (period.endedAt !== null) continue;
      point.count += 1;
      point.costMinor += period.costMinor;
      if (period.uncostedMinor > 0) point.uncosted += 1;
    }
  }
  return [...out.values()];
}

/** Every currency's points, oldest date first; a currency with nothing on a date has no point. */
export function investmentPerformance(input: PerformanceInput): InvestmentPerformance {
  const gold: GoldPerformancePoint[] = [];
  const wallets: WalletPerformancePoint[] = [];
  for (const date of input.dates) {
    gold.push(...goldAt(input, date.asOf));
    wallets.push(...walletsAt(input, date));
  }
  return { gold, wallets };
}

/** Simple gain over cost in basis points, toward zero; null without a cost above zero (D5). */
export function gainBasisPoints(gainMinor: MinorAmount, costMinor: MinorAmount): number | null {
  if (costMinor <= 0) return null;
  return Number((BigInt(gainMinor) * 10_000n) / BigInt(costMinor));
}
