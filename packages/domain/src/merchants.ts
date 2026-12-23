// Merchants, products and prices (ADR-053, EP-045). Pure and exact: ids derive from names, units
// compare by exact factors, and prices per unit are fractions compared with BigInt, rounded only
// for display. Nothing here touches money or a currency rate (ADR-001).
import type {
  CurrencyCode,
  LocalDate,
  Refund,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { DEFAULT_REPORTING, countsInReports, type ReportingOptions } from './history.ts';
import { checkedAdd, checkedSubtract } from './money.ts';
import { refundLines } from './refunds.ts';
import { uuidV5 } from './uuidV5.ts';

/** Namespaces of merchant and product ids. Never change them: stored ids derive from them. */
const MERCHANT_NAMESPACE = 'b4a3f0f2-3c1e-4f5d-9a59-2f8c6d1e7a40';
const PRODUCT_NAMESPACE = 'e1d7c9a2-58b4-4c3e-8f0a-6b2d9e4f1c73';

/** A name as stored: NFC, trimmed, inner runs of white space made one space; case is kept. */
export function cleanName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

/**
 * The key two merchant names are compared by (ADR-053): NFKC and lower case, with every space
 * removed, as receipts compare merchant names (ADR-052, D7).
 */
export function normalizeMerchantName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
}

/** The same profile and the same normalized name always give the same id, on any device. */
export function merchantId(ownerId: Uuid, name: string): Uuid {
  return uuidV5(MERCHANT_NAMESPACE, `${ownerId}|${normalizeMerchantName(name)}`);
}

/** The key of a product: its name and brand, NFKC, lower case, spaces collapsed (ADR-053). */
export function productKey(name: string, brand: string | null): string {
  const fold = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
  return `${fold(name)}|${fold(brand ?? '')}`;
}

export function productId(ownerId: Uuid, name: string, brand: string | null): Uuid {
  return uuidV5(PRODUCT_NAMESPACE, `${ownerId}|${productKey(name, brand)}`);
}

/** A measure units can be compared within (ADR-053). */
export type Measure = 'mass' | 'volume' | 'count';

/** Known units, in their base unit of the measure (g, ml, piece). */
const UNITS: Record<string, { measure: Measure; factor: bigint }> = {
  g: { measure: 'mass', factor: 1n },
  kg: { measure: 'mass', factor: 1000n },
  ml: { measure: 'volume', factor: 1n },
  l: { measure: 'volume', factor: 1000n },
  piece: { measure: 'count', factor: 1n },
  pcs: { measure: 'count', factor: 1n },
  pc: { measure: 'count', factor: 1n },
};

/** The units the picker offers, in order. */
export const KNOWN_UNITS = ['piece', 'kg', 'g', 'l', 'ml'] as const;

/** The unit a price is shown per, for each measure. */
const DISPLAY_UNIT: Record<Measure, { unit: string; factor: bigint }> = {
  mass: { unit: 'kg', factor: 1000n },
  volume: { unit: 'l', factor: 1000n },
  count: { unit: 'piece', factor: 1n },
};

/**
 * What a typed unit compares with: a measure, or the unit itself, case and spaces ignored. No unit
 * compares as a piece only when typed so; an empty unit is its own group.
 */
export function unitGroup(unit: string | null): string {
  const key = (unit ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
  const known = UNITS[key];
  return known ? known.measure : `unit:${key}`;
}

/** The unit a group's price is shown per: kg, l or piece for a measure, else the unit typed. */
export function displayUnitOf(group: string, typed: string | null): string | null {
  if (group === 'mass' || group === 'volume' || group === 'count') return DISPLAY_UNIT[group].unit;
  return typed;
}

/** A quantity in thousandths, exactly ("1.25" is 1250). */
function thousandths(quantity: string): bigint {
  const [whole = '0', fraction = ''] = quantity.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}

/** A price per display unit as an exact fraction: minor units over amount. */
export interface UnitPrice {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

/** The price per display unit of `totalMinor` for `quantity` of `unit`, exactly. */
export function unitPrice(totalMinor: number, quantity: string, unit: string | null): UnitPrice {
  const key = (unit ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
  const known = UNITS[key];
  const display = known ? DISPLAY_UNIT[known.measure].factor : 1n;
  const factor = known ? known.factor : 1n;
  // total / (quantity × factor / display), with the quantity in thousandths.
  return {
    numerator: BigInt(totalMinor) * 1000n * display,
    denominator: thousandths(quantity) * factor,
  };
}

/** −1, 0 or 1 as `a` is below, equal to or above `b`. */
export function compareUnitPrices(a: UnitPrice, b: UnitPrice): number {
  const left = a.numerator * b.denominator;
  const right = b.numerator * a.denominator;
  return left < right ? -1 : left > right ? 1 : 0;
}

/** A price per unit in minor units, rounded half away from zero, for display only. */
export function roundUnitPrice(p: UnitPrice): number {
  if (p.denominator === 0n) return 0;
  return Number((p.numerator * 2n + p.denominator) / (p.denominator * 2n));
}

/** One purchase of a product, from a confirmed receipt (ADR-053). */
export interface PricePoint {
  readonly receiptId: Uuid;
  readonly date: LocalDate;
  readonly merchantId: Uuid | null;
  readonly merchantName: string | null;
  readonly currency: CurrencyCode;
  readonly quantity: string;
  readonly unit: string | null;
  /** The item's total after its own discount and tax. */
  readonly totalMinor: number;
}

/** Prices of one product in one currency and one comparable unit group. */
export interface PriceGroup {
  readonly currency: CurrencyCode;
  readonly group: string;
  /** The unit prices are shown per. */
  readonly displayUnit: string | null;
  /** Oldest first. */
  readonly points: readonly (PricePoint & { readonly perUnitMinor: number })[];
  readonly lowest: PricePoint & { readonly perUnitMinor: number };
  readonly latest: PricePoint & { readonly perUnitMinor: number };
  /** Latest less the purchase before it, per unit, in minor units; null with one purchase. */
  readonly changeMinor: number | null;
}

/**
 * A product's prices, per currency and comparable unit (ADR-053): never converted between
 * currencies or between units of different measures. Groups are by currency, then unit group.
 */
export function priceGroups(points: readonly PricePoint[]): PriceGroup[] {
  const byKey = new Map<string, PricePoint[]>();
  for (const p of points) {
    if (thousandths(p.quantity) <= 0n) continue;
    const key = `${p.currency}|${unitGroup(p.unit)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), p]);
  }
  const groups: PriceGroup[] = [];
  for (const [key, list] of [...byKey].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const [currency, group] = key.split('|') as [CurrencyCode, string];
    const sorted = [...list]
      .sort((a, b) =>
        a.date < b.date ? -1 : a.date > b.date ? 1 : a.receiptId < b.receiptId ? -1 : 1,
      )
      .map((p) => ({ point: p, price: unitPrice(p.totalMinor, p.quantity, p.unit) }));
    const shown = sorted.map(({ point, price }) => ({
      ...point,
      perUnitMinor: roundUnitPrice(price),
    }));
    let lowest = 0;
    sorted.forEach((s, i) => {
      const best = sorted[lowest];
      if (best && compareUnitPrices(s.price, best.price) < 0) lowest = i;
    });
    const last = shown[shown.length - 1];
    const before = shown[shown.length - 2];
    if (!last) continue;
    groups.push({
      currency,
      group,
      displayUnit: displayUnitOf(group, list[0]?.unit ?? null),
      points: shown,
      lowest: shown[lowest] ?? last,
      latest: last,
      changeMinor: before ? last.perUnitMinor - before.perUnitMinor : null,
    });
  }
  return groups;
}

/** A merchant's spending in one month and currency (ADR-053): expenses less their refunds. */
export interface MerchantMonth {
  /** `YYYY-MM`, local (ADR-005). */
  readonly month: string;
  readonly currency: CurrencyCode;
  readonly grossMinor: number;
  readonly refundsMinor: number;
  /** Below zero when more came back in the month than was spent. */
  readonly netMinor: number;
}

/**
 * A merchant's spending by month and currency, newest month first (ADR-053). Expenses that count
 * in reports (ADR-002) count in their own month, each once; a refund of one counts in the refund's
 * month (ADR-025), so each month matches S03 filtered to the merchant and that month. Incomes at
 * the merchant are not spending.
 */
export function merchantSpending(
  transactions: readonly Transaction[],
  refunds: readonly Refund[],
  options: ReportingOptions = DEFAULT_REPORTING,
): MerchantMonth[] {
  const totals = new Map<string, { gross: number; refunds: number }>();
  const add = (month: string, currency: CurrencyCode, gross: number, back: number) => {
    const key = `${month}|${currency}`;
    const t = totals.get(key) ?? { gross: 0, refunds: 0 };
    totals.set(key, { gross: checkedAdd(t.gross, gross), refunds: checkedAdd(t.refunds, back) });
  };
  const originals = new Map<Uuid, Transaction>();
  for (const t of transactions) {
    if (originals.has(t.id) || t.kind !== 'expense' || !countsInReports(t, options)) continue;
    originals.set(t.id, t);
    add(t.occurredLocalDate.slice(0, 7), t.currency, t.amountMinor, 0);
  }
  const linked = refunds.filter(
    (r) => r.originalTransactionId !== null && originals.has(r.originalTransactionId),
  );
  for (const line of refundLines(linked, originals, options)) {
    add(line.occurredLocalDate.slice(0, 7), line.currency, 0, line.amountMinor);
  }
  return [...totals]
    .map(([key, t]) => {
      const [month, currency] = key.split('|') as [string, CurrencyCode];
      return {
        month,
        currency,
        grossMinor: t.gross,
        refundsMinor: t.refunds,
        netMinor: checkedSubtract(t.gross, t.refunds),
      };
    })
    .sort((a, b) =>
      a.month !== b.month ? (a.month < b.month ? 1 : -1) : a.currency < b.currency ? -1 : 1,
    );
}

/** One merchant's prices within a price group (EP-062, S26). */
export interface MerchantPrice {
  /** Null for purchases with no merchant on their receipt. */
  readonly merchantId: Uuid | null;
  readonly merchantName: string | null;
  /** Its lowest price per unit, and the purchase it comes from. */
  readonly lowest: PricePoint & { readonly perUnitMinor: number };
  /** Its most recent purchase. */
  readonly latest: PricePoint & { readonly perUnitMinor: number };
  readonly count: number;
}

/**
 * Lowest prices by merchant within one group (ADR-053): one currency and one comparable unit, so
 * nothing is converted. Cheapest first, compared exactly, then by name; purchases with no
 * merchant come last, together.
 */
export function merchantPrices(group: PriceGroup): MerchantPrice[] {
  const byMerchant = new Map<string, (PricePoint & { perUnitMinor: number })[]>();
  for (const p of group.points) {
    const key = p.merchantId ?? '';
    byMerchant.set(key, [...(byMerchant.get(key) ?? []), p]);
  }
  const exact = (p: PricePoint) => unitPrice(p.totalMinor, p.quantity, p.unit);
  const rows = [...byMerchant.values()].map((points) => {
    let lowest = points[0]!;
    for (const p of points) if (compareUnitPrices(exact(p), exact(lowest)) < 0) lowest = p;
    // Points are oldest first, so the last is the latest.
    const latest = points[points.length - 1]!;
    return {
      merchantId: latest.merchantId,
      // A receipt's typed name is not a merchant (M3), so the group without one has no name.
      merchantName: latest.merchantId === null ? null : latest.merchantName,
      lowest,
      latest,
      count: points.length,
    };
  });
  return rows.sort(
    (a, b) =>
      Number(a.merchantId === null) - Number(b.merchantId === null) ||
      compareUnitPrices(exact(a.lowest), exact(b.lowest)) ||
      (a.merchantName ?? '').localeCompare(b.merchantName ?? ''),
  );
}
