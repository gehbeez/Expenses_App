// Gold holdings (EP-043; ADR-023, ADR-031). Pure and worked out on each read: weights, cost basis
// and gains are never stored. Weights are exact integers of 0.0000001 g (BigInt); money is integer
// minor units, rounded half away from zero once per step, in trade order.
import type {
  GoldForm,
  GoldPurity,
  HoldingPrice,
  HoldingTrade,
  LocalDate,
  MinorAmount,
  Uuid,
  WeightUnit,
} from '@expense-planner/contracts';
import { DomainError } from './errors.ts';

/** Units of 0.0000001 g in one gram. */
export const UNITS_PER_GRAM = 10_000_000n;

/** Units of 0.0000001 g in one of each weight unit; exact (ADR-031). */
export const UNITS_PER: Readonly<Record<WeightUnit, bigint>> = {
  g: UNITS_PER_GRAM,
  kg: 1000n * UNITS_PER_GRAM,
  /** 31.1034768 g. */
  ozt: 311_034_768n,
  /** 11.6638038 g. */
  tola: 116_638_038n,
};

/** `n / d` rounded half away from zero, for d > 0. */
export function divRound(n: bigint, d: bigint): bigint {
  if (d <= 0n) throw new DomainError('VALIDATION_ERROR', 'division by a non-positive number');
  const q = n / d;
  const r = n % d;
  const twice = 2n * (r < 0n ? -r : r);
  return twice >= d ? q + (n < 0n ? -1n : 1n) : q;
}

/** A non-negative decimal string as an integer at `scale` decimals; null when it has more. */
function decimalUnits(text: string, scale: number): bigint | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = match[2] ?? '';
  if (fraction.length > scale) return null;
  return BigInt(`${match[1] ?? '0'}${fraction.padEnd(scale, '0')}`);
}

/** A stored grams string as units. */
export function gramsToUnits(grams: string): bigint {
  const units = decimalUnits(grams, 7);
  if (units === null) throw new DomainError('VALIDATION_ERROR', `not a weight: ${grams}`);
  return units;
}

/** Units as a normalized grams string: no trailing zeros, no point for a whole gram. */
export function unitsToGrams(units: bigint): string {
  const sign = units < 0n ? '-' : '';
  const abs = units < 0n ? -units : units;
  const whole = abs / UNITS_PER_GRAM;
  const fraction = (abs % UNITS_PER_GRAM).toString().padStart(7, '0').replace(/0+$/, '');
  return `${sign}${whole}${fraction === '' ? '' : `.${fraction}`}`;
}

/**
 * A weight as typed, in its unit, converted once to grams (ADR-031): exact for grams and
 * kilograms; troy ounces and tolas round half away from zero to 0.0000001 g, once, at entry, and
 * the typed value is kept beside it. Null when the text is not a weight above zero with at most 7
 * decimals, or when it rounds to nothing.
 */
export function enteredToGrams(entered: string, unit: WeightUnit): string | null {
  const scaled = decimalUnits(entered, 7);
  if (scaled === null || scaled <= 0n) return null;
  const units = divRound(scaled * UNITS_PER[unit], UNITS_PER_GRAM);
  if (units <= 0n || units >= 10n ** 17n) return null;
  return unitsToGrams(units);
}

/** A typed weight in its own unit, normalized ("01.50" is "1.5"); null when not above zero. */
export function normalizeWeight(entered: string): string | null {
  const scaled = decimalUnits(entered.trim(), 7);
  if (scaled === null || scaled <= 0n || scaled >= 10n ** 17n) return null;
  return unitsToGrams(scaled);
}

/** A typed fineness normalized ("999.90" is "999.9"); null when not above 0 and at most 1000. */
export function normalizeFineness(text: string): string | null {
  const units = decimalUnits(text, 2);
  if (units === null || units <= 0n || units > 100_000n) return null;
  const whole = units / 100n;
  const fraction = (units % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return `${whole}${fraction === '' ? '' : `.${fraction}`}`;
}

/** The same purity: the same karat, or the same normalized fineness; never one for the other. */
export function samePurity(a: GoldPurity, b: GoldPurity): boolean {
  if (a.kind === 'karat' && b.kind === 'karat') return a.karat === b.karat;
  if (a.kind === 'fineness' && b.kind === 'fineness') {
    return normalizeFineness(a.fineness) === normalizeFineness(b.fineness);
  }
  return false;
}

/** Pure gold content of a gross weight (ADR-031), in units, rounded half away from zero. */
export function pureUnits(units: bigint, purity: GoldPurity): bigint {
  if (purity.kind === 'karat') return divRound(units * BigInt(purity.karat), 24n);
  const thousandths = decimalUnits(purity.fineness, 2);
  if (thousandths === null) throw new DomainError('VALIDATION_ERROR', 'not a fineness');
  return divRound(units * thousandths, 100_000n);
}

type Ordered = Pick<HoldingTrade, 'id' | 'occurredLocalDate' | 'occurredAt' | 'createdAt'>;

/**
 * The order trades apply in, the same on every device: local date, then the instant, then when it
 * was recorded, then the id (owner, 2026-12-21: deterministic for trades on the same date).
 */
export function tradeOrder(a: Ordered, b: Ordered): number {
  if (a.occurredLocalDate !== b.occurredLocalDate) {
    return a.occurredLocalDate < b.occurredLocalDate ? -1 : 1;
  }
  if (a.occurredAt !== b.occurredAt) return a.occurredAt < b.occurredAt ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** A trade's amount in the holding's cost currency: its cost, or a sale's net proceeds (ADR-023). */
export function tradeCostMinor(t: Pick<HoldingTrade, 'amountMinor' | 'conversion'>): MinorAmount {
  return t.conversion?.convertedMinor ?? t.amountMinor;
}

type PositionTrade = Pick<
  HoldingTrade,
  | 'id'
  | 'side'
  | 'grams'
  | 'amountMinor'
  | 'conversion'
  | 'status'
  | 'deletedAt'
  | 'occurredLocalDate'
  | 'occurredAt'
  | 'createdAt'
>;

/** A live trade with the holding after it, in trade order. */
export interface PositionLine<T extends PositionTrade = PositionTrade> {
  trade: T;
  /** Weight held after this trade, in units. */
  heldUnits: bigint;
  /** Cost basis left after it, in the cost currency. */
  remainingCostMinor: MinorAmount;
  /** For a sale: cost removed at the average and the realized gain (proceeds less that cost). */
  costRemovedMinor: MinorAmount | null;
  realizedGainMinor: MinorAmount | null;
}

export interface HoldingPosition<T extends PositionTrade = PositionTrade> {
  heldUnits: bigint;
  remainingCostMinor: MinorAmount;
  realizedGainMinor: MinorAmount;
  lines: PositionLine<T>[];
}

/** Live trades: posted and not deleted. A voided trade is kept but counts nothing (Q3). */
export function liveTrades<T extends Pick<HoldingTrade, 'status' | 'deletedAt'>>(
  trades: readonly T[],
): T[] {
  return trades.filter((t) => t.status === 'posted' && t.deletedAt === null);
}

/**
 * Weighted-average cost (ADR-023): a purchase adds its weight and cost; a sale removes cost at the
 * average, cost × sold / held, rounded half away from zero, and the sale of all that is left
 * removes all remaining cost, so nothing is left over. Refused (null) when any trade would sell
 * more than is held at that point, so no holding or cost basis is ever negative.
 */
export function holdingPosition<T extends PositionTrade>(
  trades: readonly T[],
): HoldingPosition<T> | { oversoldTradeId: Uuid } {
  let held = 0n;
  let cost = 0n;
  let realized = 0n;
  const lines: PositionLine<T>[] = [];
  for (const trade of liveTrades(trades).sort(tradeOrder)) {
    const units = gramsToUnits(trade.grams);
    const amount = BigInt(tradeCostMinor(trade));
    if (trade.side === 'buy') {
      held += units;
      cost += amount;
      lines.push({
        trade,
        heldUnits: held,
        remainingCostMinor: Number(cost),
        costRemovedMinor: null,
        realizedGainMinor: null,
      });
      continue;
    }
    if (units > held) return { oversoldTradeId: trade.id };
    const removed = units === held ? cost : divRound(cost * units, held);
    held -= units;
    cost -= removed;
    realized += amount - removed;
    lines.push({
      trade,
      heldUnits: held,
      remainingCostMinor: Number(cost),
      costRemovedMinor: Number(removed),
      realizedGainMinor: Number(amount - removed),
    });
  }
  return {
    heldUnits: held,
    remainingCostMinor: Number(cost),
    realizedGainMinor: Number(realized),
    lines,
  };
}

/** Whether the position was refused because a sale exceeds what is held. */
export function isOversold(
  position: HoldingPosition | { oversoldTradeId: Uuid },
): position is { oversoldTradeId: Uuid } {
  return 'oversoldTradeId' in position;
}

type PricedHolding = { form: GoldForm; purity: GoldPurity; currency: string };

/**
 * The price that values a holding on a date (ADR-031): its own form, purity and cost currency, the
 * latest dated on or before the date (then the latest recorded, then the id). Never a price of
 * another purity, form or currency, and never a later price for an earlier date. Null when none.
 */
export function priceFor<
  P extends Pick<
    HoldingPrice,
    'id' | 'form' | 'purity' | 'currency' | 'date' | 'createdAt' | 'deletedAt'
  >,
>(holding: PricedHolding, prices: readonly P[], onDate: LocalDate): P | null {
  let best: P | null = null;
  for (const p of prices) {
    if (p.deletedAt !== null || p.date > onDate) continue;
    if (p.form !== holding.form || p.currency !== holding.currency) continue;
    if (!samePurity(p.purity, holding.purity)) continue;
    if (
      best === null ||
      p.date > best.date ||
      (p.date === best.date &&
        (p.createdAt > best.createdAt || (p.createdAt === best.createdAt && p.id > best.id)))
    ) {
      best = p;
    }
  }
  return best;
}

/** A weight's value at a price per unit, rounded half away from zero (an estimate, ADR-031). */
export function valueAtPrice(
  heldUnits: bigint,
  price: Pick<HoldingPrice, 'unit' | 'priceMinor'>,
): MinorAmount {
  const value = divRound(heldUnits * BigInt(price.priceMinor), UNITS_PER[price.unit]);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new DomainError('VALIDATION_ERROR', 'value out of range');
  }
  return Number(value);
}
