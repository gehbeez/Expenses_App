// EP-048 (ADR-022): a transaction split across categories. The ledger still posts one entry for the
// full amount; the lines only say which categories it counts under. Every report reads a
// transaction's categories through `categoryLines`, so a split counts once per line.
import type { Allocation, Transaction, Uuid } from '@expense-planner/contracts';
import { DomainError } from './errors.ts';
import { checkedAdd } from './money.ts';

// The same values as contracts' MAX_SPLIT_LINES and SPLIT_SCHEMA_VERSION; domain imports
// only types from contracts (ADR-009). A contracts test keeps them equal.
export const MAX_SPLIT_LINES = 200;
export const SPLIT_SCHEMA_VERSION = 3;

/** One category a transaction counts under, with the part of its amount that counts there. */
export interface CategoryLine {
  categoryId: Uuid;
  amountMinor: number;
}

/**
 * A transaction's category lines (ADR-022, "one read path"): its allocations, or one line for its
 * full amount from `categoryId`. A transaction with neither has no lines.
 */
export function categoryLines(
  t: Pick<Transaction, 'categoryId' | 'amountMinor' | 'allocations'>,
): CategoryLine[] {
  if (t.allocations !== undefined) {
    return t.allocations.map((l) => ({ categoryId: l.categoryId, amountMinor: l.amountMinor }));
  }
  return t.categoryId === null ? [] : [{ categoryId: t.categoryId, amountMinor: t.amountMinor }];
}

/** Whether a transaction is split across categories. */
export function isSplit(t: Pick<Transaction, 'allocations'>): boolean {
  return t.allocations !== undefined;
}

/** The part of a transaction that counts under any of the given categories (S03 filter, D9). */
export function matchingAmount(
  t: Pick<Transaction, 'categoryId' | 'amountMinor' | 'allocations'>,
  categoryIds: ReadonlySet<Uuid>,
): number {
  let total = 0;
  for (const line of categoryLines(t)) {
    if (categoryIds.has(line.categoryId)) total = checkedAdd(total, line.amountMinor);
  }
  return total;
}

/**
 * Splits `total` (a non-negative integer) in proportion to `weights`, exactly: each part is
 * rounded down and the units left over go to the largest remainders, the earlier line first on a
 * tie (ADR-022). The parts always add up to `total`. With no positive weight, everything is 0
 * except the first part, which takes the total.
 */
export function allocateByLargestRemainder(total: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new DomainError('VALIDATION_ERROR', 'the total must be a whole non-negative amount');
  }
  if (weights.length === 0) return [];
  const sum = weights.reduce((s, w) => checkedAdd(s, w), 0);
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  // BigInt keeps total × weight exact beyond 2^53.
  const bigTotal = BigInt(total);
  const bigSum = BigInt(sum);
  const parts = weights.map((w) => (bigTotal * BigInt(w)) / bigSum);
  const remainders = weights.map((w, i) => ({ i, r: (bigTotal * BigInt(w)) % bigSum }));
  let left = bigTotal - parts.reduce((s, p) => s + p, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (left === 0n) break;
    parts[i] = (parts[i] ?? 0n) + 1n;
    left -= 1n;
  }
  return parts.map(Number);
}

/**
 * The ledger's check of a split (ADR-022): two to 200 lines, positive amounts, one line per
 * category, adding up exactly to the amount, and no single category beside them. Category kinds
 * are checked by the application against the category repository, as for `categoryId`.
 */
export function checkAllocations(input: {
  categoryId: Uuid | null;
  amountMinor: number;
  allocations?: Allocation[] | undefined;
}): void {
  const lines = input.allocations;
  if (lines === undefined) return;
  const fail = (message: string) => {
    throw new DomainError('VALIDATION_ERROR', message);
  };
  if (input.categoryId !== null) fail('a split transaction has no single category');
  if (lines.length < 2 || lines.length > MAX_SPLIT_LINES) {
    fail(`a split has 2 to ${MAX_SPLIT_LINES} lines`);
  }
  const seen = new Set<Uuid>();
  let sum = 0;
  for (const line of lines) {
    if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) {
      fail('each line has a positive amount');
    }
    if (seen.has(line.categoryId)) fail('one line per category');
    seen.add(line.categoryId);
    sum = checkedAdd(sum, line.amountMinor);
  }
  if (sum !== input.amountMinor) fail(`the lines add up to ${sum}, not ${input.amountMinor}`);
}

/** Whether two sets of lines are the same, in the same order. Absent means not split. */
export function sameAllocations(a: Allocation[] | undefined, b: Allocation[] | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.length === b.length &&
    a.every((l, i) => {
      const m = b[i];
      return (
        m !== undefined &&
        l.categoryId === m.categoryId &&
        l.amountMinor === m.amountMinor &&
        l.note === m.note
      );
    })
  );
}

/** The `schemaVersion` a transaction is stored at: 3 when split (ADR-022), 2 otherwise. */
export function transactionSchemaVersion(t: Pick<Transaction, 'allocations'>): number {
  return t.allocations === undefined ? 2 : SPLIT_SCHEMA_VERSION;
}

/**
 * A split transaction cut down to its lines in `categoryIds`, with its amount the sum of those lines,
 * so a report filtered by category counts only the matching part (S10, D9). A transaction that is
 * not split is returned as it is. For reading only: the result is never stored.
 */
export function narrowToCategories<
  T extends Pick<Transaction, 'categoryId' | 'amountMinor' | 'allocations'>,
>(t: T, categoryIds: ReadonlySet<Uuid>): T {
  if (t.allocations === undefined) return t;
  const lines = t.allocations.filter((l) => categoryIds.has(l.categoryId));
  return { ...t, allocations: lines, amountMinor: matchingAmount(t, categoryIds) };
}
