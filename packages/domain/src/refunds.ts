// Refunds in reports and budgets (ADR-025). One shared line, so every figure subtracts alike.
import type {
  CurrencyCode,
  LocalDate,
  Priority,
  Refund,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { allocateByLargestRemainder } from './allocations.ts';
import { DEFAULT_REPORTING, refundCountsInReports, type ReportingOptions } from './history.ts';
import { checkedAdd, checkedSubtract } from './money.ts';

/** What a refund subtracts: the applied amount, in the original's currency, in its own month. */
export interface RefundLine {
  refundId: Uuid;
  walletId: Uuid;
  categoryId: Uuid;
  currency: CurrencyCode;
  amountMinor: number;
  occurredLocalDate: LocalDate;
  /** From the original; "not set" for an unlinked refund. */
  priority: Priority | null;
}

export interface RefundsOutstanding {
  refundedMinor: number;
  refundableMinor: number;
}

/** What has come back on an expense, and what still can (S05, INV-D20). */
export function refundsOutstanding(
  original: Pick<Transaction, 'id' | 'amountMinor'>,
  refunds: readonly Refund[],
): RefundsOutstanding {
  let refundedMinor = 0;
  for (const r of refunds) {
    if (r.originalTransactionId === original.id && r.status === 'posted') {
      refundedMinor = checkedAdd(refundedMinor, r.appliedAmountMinor);
    }
  }
  return {
    refundedMinor,
    refundableMinor: checkedSubtract(original.amountMinor, refundedMinor),
  };
}

/**
 * The refunds that count, with a linked refund's category and priority read from its original,
 * so a later category change moves the refund too (ADR-020). A refund whose original is not
 * available has no category to count under; EP-049's incomplete-report warning covers it.
 *
 * EP-048 (D3): a refund of a split expense is spread across the original's lines in proportion
 * to their amounts, exactly (largest remainder, in line order), one line per category. The spread
 * is worked out on every read from the current lines, never stored.
 */
export function refundLines(
  refunds: readonly Refund[],
  originals: ReadonlyMap<
    Uuid,
    Pick<Transaction, 'categoryId' | 'priority'> & Partial<Pick<Transaction, 'allocations'>>
  >,
  options: ReportingOptions = DEFAULT_REPORTING,
): RefundLine[] {
  const lines: RefundLine[] = [];
  for (const r of refunds) {
    if (!refundCountsInReports(r, options)) continue;
    const original =
      r.originalTransactionId === null ? null : originals.get(r.originalTransactionId);
    const line = (categoryId: Uuid, amountMinor: number): RefundLine => ({
      refundId: r.id,
      walletId: r.walletId,
      categoryId,
      currency: r.appliedCurrency,
      amountMinor,
      occurredLocalDate: r.occurredLocalDate,
      priority: original?.priority ?? null,
    });
    const split = original?.allocations;
    if (split !== undefined) {
      const parts = allocateByLargestRemainder(
        r.appliedAmountMinor,
        split.map((l) => l.amountMinor),
      );
      split.forEach((l, i) => {
        const part = parts[i] ?? 0;
        if (part > 0) lines.push(line(l.categoryId, part));
      });
      continue;
    }
    const categoryId = r.originalTransactionId === null ? r.categoryId : original?.categoryId;
    if (!categoryId) continue;
    lines.push(line(categoryId, r.appliedAmountMinor));
  }
  return lines;
}
