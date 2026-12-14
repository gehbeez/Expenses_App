// ADR-049 (EP-113): a paid charge on money lent given back. Pure; nothing here is stored.
import type {
  Debt,
  DebtSettlement,
  IncomeReturnLine,
  LocalDate,
  MinorAmount,
  Refund,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { allocateByLargestRemainder, categoryLines } from './allocations.ts';
import { lentChargeAmountOf } from './debts.ts';
import { checkedAdd, checkedSubtract } from './money.ts';
import {
  DEFAULT_REPORTING,
  incomeReturnCountsInReports,
  type ReportingOptions,
} from './history.ts';
import type { RefundLine } from './refunds.ts';

/** Equals `INCOME_RETURN_REFUND_SCHEMA_VERSION` in contracts; domain imports only types. */
export const INCOME_RETURN_SCHEMA_VERSION = 3;

/** Equals `INCOME_TRANSACTION_RETURN_SCHEMA_VERSION` in contracts (ADR-050). */
export const INCOME_TRANSACTION_RETURN_SCHEMA_VERSION = 4;

/** True for a refund that gives income back (ADR-049), never an expense refund (ADR-025). */
export function isIncomeReturn(r: Pick<Refund, 'returnsIncome'>): boolean {
  return r.returnsIncome === true;
}

/** What one payment paid of one charge on money lent. */
export interface ChargePayment {
  chargeId: Uuid;
  paymentId: Uuid;
  paidMinor: MinorAmount;
  /** The payment's date: a return of it is never dated before it (R13). */
  paymentLocalDate: LocalDate;
}

function chargeOrder(
  a: { occurredAt: string; recordedAt: string; id: Uuid },
  b: { occurredAt: string; recordedAt: string; id: Uuid },
): number {
  if (a.occurredAt !== b.occurredAt) return a.occurredAt < b.occurredAt ? -1 : 1;
  if (a.recordedAt !== b.recordedAt) return a.recordedAt < b.recordedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * EP-113 (P1): which payment paid which charge. The charge parts of the debt's active payments,
 * in payment-date order (then recording time, then id), fill the charges oldest first (A1).
 * Derived on every read, never stored. Totals per charge equal `lentChargeStates`.
 */
export function lentChargePayments(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
): ChargePayment[] {
  const charges = [...(debt.lentCharges ?? [])]
    .filter((c) => c.status === 'posted')
    .sort(chargeOrder)
    .map((c) => ({ id: c.id, left: lentChargeAmountOf(c) }));
  const payments = [...settlements]
    .filter((s) => s.debtId === debt.id && s.status === 'posted' && (s.chargeMinor ?? 0) > 0)
    .sort((a, b) =>
      chargeOrder({ ...a, recordedAt: a.createdAt }, { ...b, recordedAt: b.createdAt }),
    );
  const result: ChargePayment[] = [];
  let index = 0;
  for (const payment of payments) {
    let part = payment.chargeMinor ?? 0;
    while (part > 0 && index < charges.length) {
      const charge = charges[index];
      if (!charge) break;
      const take = Math.min(part, charge.left);
      if (take > 0) {
        result.push({
          chargeId: charge.id,
          paymentId: payment.id,
          paidMinor: take,
          paymentLocalDate: payment.occurredLocalDate,
        });
        charge.left = checkedSubtract(charge.left, take);
        part = checkedSubtract(part, take);
      }
      if (charge.left === 0) index += 1;
    }
  }
  return result;
}

/** One payment's share of a charge, with what has been given back of it. */
export interface ReturnablePayment extends ChargePayment {
  returnedMinor: MinorAmount;
  /** Paid less active returns; never below zero for a consistent ledger. */
  returnableMinor: number;
}

/** The active income returns of a debt. */
export function activeIncomeReturns(debtId: Uuid, refunds: Iterable<Refund>): Refund[] {
  return [...refunds].filter(
    (r) =>
      isIncomeReturn(r) &&
      r.againstDebtId === debtId &&
      r.status === 'posted' &&
      r.deletedAt === null,
  );
}

/**
 * Each payment's share of each charge, with its active returns (R5, R12). A return part of a
 * payment that no longer pays the charge shows with nothing paid, so `returnableMinor` is
 * negative: `strandedReturns` reports it.
 */
export function returnablePayments(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
  refunds: Iterable<Refund>,
): ReturnablePayment[] {
  const rows = new Map<string, ReturnablePayment>();
  const key = (chargeId: Uuid, paymentId: Uuid) => `${chargeId}|${paymentId}`;
  for (const p of lentChargePayments(debt, settlements)) {
    rows.set(key(p.chargeId, p.paymentId), {
      ...p,
      returnedMinor: 0,
      returnableMinor: p.paidMinor,
    });
  }
  for (const r of activeIncomeReturns(debt.id, refunds)) {
    if (r.chargeId === undefined) continue;
    for (const part of r.parts ?? []) {
      const k = key(r.chargeId, part.paymentId);
      const row = rows.get(k) ?? {
        chargeId: r.chargeId,
        paymentId: part.paymentId,
        paidMinor: 0,
        paymentLocalDate: r.occurredLocalDate,
        returnedMinor: 0,
        returnableMinor: 0,
      };
      const returned = checkedAdd(row.returnedMinor, part.amountMinor);
      rows.set(k, {
        ...row,
        returnedMinor: returned,
        returnableMinor: checkedSubtract(row.paidMinor, returned),
      });
    }
  }
  return [...rows.values()];
}

/** What has been returned of each charge (S15 "Returned x"). */
export function returnedOfCharge(
  debtId: Uuid,
  chargeId: Uuid,
  refunds: Iterable<Refund>,
): MinorAmount {
  let total = 0;
  for (const r of activeIncomeReturns(debtId, refunds)) {
    if (r.chargeId === chargeId) total = checkedAdd(total, r.amountMinor);
  }
  return total;
}

/**
 * EP-113 (P2): the (charge, payment) pairs whose active returns exceed what the payment paid of
 * the charge. Empty for a consistent debt; any command that would leave one is refused.
 */
export function strandedReturns(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
  refunds: Iterable<Refund>,
): ReturnablePayment[] {
  if (debt.status === 'void') {
    return returnablePayments(debt, [], refunds).filter((p) => p.returnedMinor > 0);
  }
  return returnablePayments(debt, settlements, refunds).filter((p) => p.returnableMinor < 0);
}

/** Whether an income return counts in reports: posted, not deleted, in reports (ADR-049). */
export function incomeReturnCounts(r: Refund): boolean {
  return incomeReturnCountsInReports(r, DEFAULT_REPORTING);
}

/**
 * The report lines of income returns (ADR-049): one per part, in the income category of the
 * charge income its payment recorded, in the return's month and currency. Lines have the
 * `RefundLine` shape, so income roll-ups subtract them as expense roll-ups subtract refunds. A
 * part whose payment or income is not available locally has no category and is left out
 * (EP-049's incomplete-report warning covers it).
 */
export function incomeReturnLines(
  refunds: readonly Refund[],
  incomeCategoryOfPayment: ReadonlyMap<Uuid, Uuid>,
): RefundLine[] {
  const lines: RefundLine[] = [];
  for (const r of refunds) {
    if (!incomeReturnCounts(r) || isIncomeTransactionReturn(r)) continue;
    for (const part of r.parts ?? []) {
      const categoryId = incomeCategoryOfPayment.get(part.paymentId);
      if (categoryId === undefined) continue;
      lines.push({
        refundId: r.id,
        walletId: r.walletId,
        categoryId,
        currency: r.currency,
        amountMinor: part.amountMinor,
        occurredLocalDate: r.occurredLocalDate,
        priority: null,
      });
    }
  }
  return lines;
}

// ADR-050 (EP-116): returns of an income transaction.

/** True for a return of an income transaction (ADR-050), not of a charge on money lent. */
export function isIncomeTransactionReturn(
  r: Pick<Refund, 'returnsIncome' | 'originalTransactionId'>,
): boolean {
  return r.returnsIncome === true && r.originalTransactionId !== null;
}

/** What was given back of each of an income's categories, by its active returns. */
function returnedPerCategory(income: Pick<Transaction, 'categoryId'>, returns: readonly Refund[]) {
  const returned = new Map<Uuid, number>();
  for (const r of returns) {
    const lines =
      r.returnLines ??
      (income.categoryId === null
        ? []
        : [{ categoryId: income.categoryId, amountMinor: r.appliedAmountMinor }]);
    for (const l of lines) {
      returned.set(l.categoryId, checkedAdd(returned.get(l.categoryId) ?? 0, l.amountMinor));
    }
  }
  return returned;
}

/** One line of an income, with what was returned of it and what can still be (S05, the form). */
export interface ReturnableLine {
  categoryId: Uuid;
  receivedMinor: MinorAmount;
  returnedMinor: MinorAmount;
  returnableMinor: number;
}

/**
 * Each of an income's lines (its single category, or its split lines) with what its active returns
 * gave back of it. The income's whole returnable amount is the sum of `returnableMinor`.
 */
export function returnableLines(
  income: Pick<Transaction, 'id' | 'categoryId' | 'amountMinor' | 'allocations'>,
  refunds: Iterable<Refund>,
): ReturnableLine[] {
  const returns = [...refunds].filter(
    (r) =>
      isIncomeTransactionReturn(r) &&
      r.originalTransactionId === income.id &&
      r.status === 'posted' &&
      r.deletedAt === null,
  );
  const returned = returnedPerCategory(income, returns);
  return categoryLines(income).map((l) => {
    const returnedMinor = returned.get(l.categoryId) ?? 0;
    return {
      categoryId: l.categoryId,
      receivedMinor: l.amountMinor,
      returnedMinor,
      returnableMinor: checkedSubtract(l.amountMinor, returnedMinor),
    };
  });
}

/**
 * EP-116 (safeguard 3): the default lines of a return of split income, in proportion to what
 * each line can still give back, exactly (largest remainder, in line order). Never above any
 * line's returnable amount when `appliedMinor` is within the total.
 */
export function proportionalReturnLines(
  lines: readonly ReturnableLine[],
  appliedMinor: MinorAmount,
): IncomeReturnLine[] {
  const weights = lines.map((l) => Math.max(0, l.returnableMinor));
  const parts = allocateByLargestRemainder(appliedMinor, weights);
  return lines.flatMap((l, i) => {
    const amountMinor = parts[i] ?? 0;
    return amountMinor > 0 ? [{ categoryId: l.categoryId, amountMinor }] : [];
  });
}

/**
 * ADR-050 (safeguard 3): why an income's active returns no longer fit it, or null. A split
 * income's returns each hold lines adding up to their applied amount, in categories the income
 * still has, and no line has given back more than it received. A single-category income's returns
 * hold no lines.
 */
export function checkIncomeReturnLines(
  income: Pick<Transaction, 'id' | 'categoryId' | 'amountMinor' | 'allocations'>,
  returns: readonly Refund[],
): string | null {
  const split = income.allocations !== undefined;
  for (const r of returns) {
    if (!split) {
      if (r.returnLines !== undefined) return `return ${r.id} holds lines; its income is not split`;
      continue;
    }
    if (r.returnLines === undefined) return `return ${r.id} has no lines; its income is split`;
    const sum = r.returnLines.reduce((s, l) => checkedAdd(s, l.amountMinor), 0);
    if (sum !== r.appliedAmountMinor) return `return ${r.id}: its lines do not add up`;
  }
  for (const line of returnableLines(income, returns)) {
    if (line.returnableMinor < 0) return `line ${line.categoryId}: returned more than received`;
  }
  if (split) {
    const categories = new Set(categoryLines(income).map((l) => l.categoryId));
    for (const r of returns) {
      for (const l of r.returnLines ?? []) {
        if (!categories.has(l.categoryId)) return `return ${r.id}: line ${l.categoryId} is gone`;
      }
    }
  }
  return null;
}

/**
 * ADR-050: the report lines of returns of income transactions, in the RefundLine shape EP-113's
 * income figures already subtract. A return counts under its income's category, read from the
 * income, or under the lines it stored for a split income; in the income's currency, in the
 * return's month. A return whose income is not available locally is left out (EP-049).
 */
export function incomeTransactionReturnLines(
  refunds: readonly Refund[],
  incomes: ReadonlyMap<Uuid, Pick<Transaction, 'categoryId'>>,
  options: ReportingOptions = DEFAULT_REPORTING,
): RefundLine[] {
  const lines: RefundLine[] = [];
  for (const r of refunds) {
    if (!isIncomeTransactionReturn(r) || !incomeReturnCountsInReports(r, options)) continue;
    const income = incomes.get(r.originalTransactionId!);
    if (!income) continue;
    const parts =
      r.returnLines ??
      (income.categoryId === null
        ? []
        : [{ categoryId: income.categoryId, amountMinor: r.appliedAmountMinor }]);
    for (const part of parts) {
      lines.push({
        refundId: r.id,
        walletId: r.walletId,
        categoryId: part.categoryId,
        currency: r.appliedCurrency,
        amountMinor: part.amountMinor,
        occurredLocalDate: r.occurredLocalDate,
        priority: null,
      });
    }
  }
  return lines;
}
