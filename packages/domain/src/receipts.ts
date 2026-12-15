// EP-017: receipts and purchases paid from several wallets (ADR-022, ADR-052 revision 2). Pure and
// exact: every amount is in minor units, every spread is the largest remainder, ties to the earlier
// line, so the same receipt always gives the same categories.
import type {
  Allocation,
  Receipt,
  ReceiptAdjustment,
  ReceiptItem,
  ReceiptLine,
  Uuid,
} from '@expense-planner/contracts';
import { allocateByLargestRemainder } from './allocations.ts';
import { DomainError } from './errors.ts';
import { checkedAdd, checkedSubtract } from './money.ts';

const isItem = (line: ReceiptLine): line is ReceiptItem => line.kind === 'item';

/** A quantity in thousandths, exactly ("1.25" is 1250). */
function thousandths(quantity: string): bigint {
  const [whole = '0', fraction = ''] = quantity.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}

/** Quantity × unit price, rounded half away from zero (ADR-052); the user may type another total. */
export function receiptLineTotal(quantity: string, unitPriceMinor: number): number {
  if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0) {
    throw new DomainError('VALIDATION_ERROR', 'receipt:unitPrice');
  }
  const product = thousandths(quantity) * BigInt(unitPriceMinor);
  const rounded = (product + 500n) / 1000n;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new DomainError('VALIDATION_ERROR', 'receipt:tooLarge');
  }
  return Number(rounded);
}

/** Splits a signed value in proportion to non-negative weights, exactly. */
function spreadSigned(value: number, weights: readonly number[]): number[] {
  if (value >= 0) return allocateByLargestRemainder(value, weights);
  return allocateByLargestRemainder(-value, weights).map((v) => (v === 0 ? 0 : -v));
}

export interface ReceiptItemShare {
  /** The line's index in the receipt. */
  readonly index: number;
  readonly categoryId: Uuid | null;
  /** Line total less its own discount, plus its own tax when prices exclude it. */
  readonly baseMinor: number;
  /** With its shares of uncategorized receipt adjustments. */
  readonly amountMinor: number;
}

export interface ReceiptCategoryTotal {
  /** Null while an item has no category yet (a draft). */
  readonly categoryId: Uuid | null;
  readonly amountMinor: number;
}

export interface ReceiptBreakdown {
  /** What the receipt adds up to: items and adjustments, each counted once. */
  readonly totalMinor: number;
  readonly items: readonly ReceiptItemShare[];
  /** Per category, in the order the categories first appear. */
  readonly categories: readonly ReceiptCategoryTotal[];
  /** VAT shown on a receipt whose prices include it: recorded, counted nowhere. */
  readonly taxIncludedMinor: number;
  /** Indexes of uncategorized adjustments with nothing to spread over (no item, or no taxable one). */
  readonly unspread: readonly number[];
}

/** How much of an adjustment counts: VAT already in the prices counts nothing. */
function countedAdjustment(
  receipt: Pick<Receipt, 'pricesIncludeTax'>,
  a: ReceiptAdjustment,
): number {
  return a.kind === 'tax' && receipt.pricesIncludeTax ? 0 : a.amountMinor;
}

/**
 * The exact effect of every line (ADR-052, revision 2). An item counts its own amount in its own
 * category. A receipt-wide adjustment with a category counts there; without one it is spread over
 * the items in proportion to their amounts: a discount and rounding over every item, a tax over the
 * taxable items. VAT included in the prices adds nothing, so it is never counted twice.
 */
export function receiptBreakdown(
  receipt: Pick<Receipt, 'pricesIncludeTax' | 'lines'>,
): ReceiptBreakdown {
  const exclusive = !receipt.pricesIncludeTax;
  const items: { index: number; line: ReceiptItem; base: number; amount: number }[] = [];
  let taxIncluded = 0;
  receipt.lines.forEach((line, index) => {
    if (!isItem(line)) return;
    let base = checkedSubtract(line.totalMinor, line.discountMinor);
    if (exclusive) base = checkedAdd(base, line.taxMinor);
    else taxIncluded = checkedAdd(taxIncluded, line.taxMinor);
    items.push({ index, line, base, amount: base });
  });

  const direct = new Map<Uuid, number>();
  const unspread: number[] = [];
  let total = items.reduce((s, i) => checkedAdd(s, i.base), 0);
  receipt.lines.forEach((line, index) => {
    if (isItem(line)) return;
    const value = countedAdjustment(receipt, line);
    if (line.kind === 'tax' && !exclusive) taxIncluded = checkedAdd(taxIncluded, line.amountMinor);
    total = checkedAdd(total, value);
    if (value === 0) return;
    if (line.categoryId !== null) {
      direct.set(line.categoryId, checkedAdd(direct.get(line.categoryId) ?? 0, value));
      return;
    }
    const eligible = items.filter((i) => line.kind !== 'tax' || i.line.taxable);
    if (eligible.length === 0) {
      unspread.push(index);
      return;
    }
    const shares = spreadSigned(
      value,
      eligible.map((i) => Math.max(0, i.base)),
    );
    eligible.forEach((item, k) => {
      item.amount = checkedAdd(item.amount, shares[k] ?? 0);
    });
  });

  const order: (Uuid | null)[] = [];
  const sums = new Map<Uuid | null, number>();
  const add = (categoryId: Uuid | null, amount: number) => {
    if (!sums.has(categoryId)) order.push(categoryId);
    sums.set(categoryId, checkedAdd(sums.get(categoryId) ?? 0, amount));
  };
  for (const item of items) add(item.line.categoryId, item.amount);
  for (const [categoryId, amount] of direct) add(categoryId, amount);
  // Adjustments with nothing to spread over still count in the total, under no category.
  for (const index of unspread) {
    const line = receipt.lines[index] as ReceiptAdjustment;
    add(null, countedAdjustment(receipt, line));
  }

  return {
    totalMinor: total,
    items: items.map((i) => ({
      index: i.index,
      categoryId: i.line.categoryId,
      baseMinor: i.base,
      amountMinor: i.amount,
    })),
    categories: order.map((categoryId) => ({ categoryId, amountMinor: sums.get(categoryId) ?? 0 })),
    taxIncludedMinor: taxIncluded,
    unspread,
  };
}

export type ReceiptProblem =
  'noItems' | 'missingCategory' | 'unspread' | 'total' | 'categoryNotPositive' | 'singleCategory';

/**
 * Why a receipt cannot be confirmed against what was paid (ADR-052): it needs items, a category on
 * every item, nothing left unspread, a total equal to the payment, every category above zero, and,
 * on a payment that keeps one category (installment purchase, debt interest, transfer fee), only
 * that category. Empty when it can.
 */
export function receiptProblems(
  receipt: Pick<Receipt, 'pricesIncludeTax' | 'lines'>,
  paid: { readonly amountMinor: number; readonly singleCategoryId?: Uuid | null },
): ReceiptProblem[] {
  const problems: ReceiptProblem[] = [];
  const breakdown = receiptBreakdown(receipt);
  if (breakdown.items.length === 0) problems.push('noItems');
  if (breakdown.items.some((i) => i.categoryId === null)) problems.push('missingCategory');
  if (breakdown.unspread.length > 0) problems.push('unspread');
  if (breakdown.totalMinor !== paid.amountMinor) problems.push('total');
  if (breakdown.categories.some((c) => c.amountMinor <= 0)) problems.push('categoryNotPositive');
  if (
    paid.singleCategoryId !== undefined &&
    breakdown.categories.some((c) => c.categoryId !== paid.singleCategoryId)
  ) {
    problems.push('singleCategory');
  }
  return problems;
}

/** One category's share of a payment, as a split line or the single category. */
export interface PurchaseLine {
  readonly categoryId: Uuid;
  readonly amountMinor: number;
  readonly note: string | null;
}

/** A payment's category fields from its lines: one category, or a split (ADR-022). */
export function categoryFields(lines: readonly PurchaseLine[]): {
  categoryId: Uuid | null;
  allocations?: Allocation[];
} {
  if (lines.length === 1) return { categoryId: (lines[0] as PurchaseLine).categoryId };
  return {
    categoryId: null,
    allocations: lines.map((l) => ({
      categoryId: l.categoryId,
      amountMinor: l.amountMinor,
      note: l.note,
    })),
  };
}

/**
 * Spreads a purchase's category lines over its payments, exactly (ADR-052, D8 and D10): each
 * payment in turn takes its amount from the categories in proportion to what is left of each, and
 * the last takes what is left. Every payment's lines add up to its amount and every category's
 * parts to its total. Lines at zero are left out.
 */
export function spreadOverPayments(
  lines: readonly PurchaseLine[],
  amounts: readonly number[],
): PurchaseLine[][] {
  const total = lines.reduce((s, l) => checkedAdd(s, l.amountMinor), 0);
  const paid = amounts.reduce((s, a) => checkedAdd(s, a), 0);
  if (total !== paid || lines.some((l) => l.amountMinor <= 0)) {
    throw new DomainError('VALIDATION_ERROR', 'group:categories');
  }
  const left = lines.map((l) => l.amountMinor);
  return amounts.map((amount, j) => {
    const parts =
      j === amounts.length - 1 ? [...left] : allocateByLargestRemainder(amount, [...left]);
    parts.forEach((part, k) => {
      left[k] = checkedSubtract(left[k] ?? 0, part);
    });
    return lines
      .map((l, k) => ({ categoryId: l.categoryId, amountMinor: parts[k] ?? 0, note: l.note }))
      .filter((l) => l.amountMinor > 0);
  });
}

/** Category totals of what was paid: single categories and split lines, live payments only. */
export function paidCategoryTotals(
  payments: readonly {
    readonly status: string;
    readonly categoryId: Uuid | null;
    readonly amountMinor: number;
    readonly allocations?: readonly Allocation[] | undefined;
  }[],
): Map<Uuid | null, number> {
  const sums = new Map<Uuid | null, number>();
  for (const p of payments) {
    if (p.status !== 'posted') continue;
    const lines = p.allocations ?? [{ categoryId: p.categoryId, amountMinor: p.amountMinor }];
    for (const l of lines)
      sums.set(l.categoryId, checkedAdd(sums.get(l.categoryId) ?? 0, l.amountMinor));
  }
  return sums;
}

/**
 * True when a receipt still matches what was paid: the same total and the same amount per category
 * (ADR-052). A confirmed receipt that does not is shown as Needs review; nothing is changed.
 */
export function receiptMatches(
  receipt: Pick<Receipt, 'pricesIncludeTax' | 'lines'>,
  payments: Parameters<typeof paidCategoryTotals>[0],
): boolean {
  const breakdown = receiptBreakdown(receipt);
  const paid = paidCategoryTotals(payments);
  const paidTotal = [...paid.values()].reduce((s, v) => checkedAdd(s, v), 0);
  if (paidTotal !== breakdown.totalMinor) return false;
  if (paid.size !== breakdown.categories.length) return false;
  return breakdown.categories.every((c) => paid.get(c.categoryId) === c.amountMinor);
}

/**
 * The payments a receipt is checked against: the live ones, or, once every one is deleted, the
 * deleted ones as they were. Deleting a whole expense or purchase leaves its receipt as it was
 * rather than Needs review; a partial deletion still does not match (ADR-052).
 */
export function receiptPayments<T extends { readonly status: string }>(
  payments: readonly T[],
): T[] {
  const live = payments.filter((p) => p.status === 'posted');
  return live.length > 0 ? live : payments.map((p) => ({ ...p, status: 'posted' }));
}

/** Merchant names compared for duplicate warnings: case and spaces ignored (ADR-052, D7). */
export function merchantKey(name: string | null): string {
  return (name ?? '').toLocaleLowerCase('en').replace(/\s+/g, '');
}
