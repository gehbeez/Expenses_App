// ADR-049 (EP-113): a paid charge on money lent given back. Pure; nothing here is stored.
import type {
  Debt,
  DebtSettlement,
  LocalDate,
  MinorAmount,
  Refund,
  Uuid,
} from '@expense-planner/contracts';
import { lentChargeAmountOf } from './debts.ts';
import { checkedAdd, checkedSubtract } from './money.ts';
import type { RefundLine } from './refunds.ts';

/** Equals `INCOME_RETURN_REFUND_SCHEMA_VERSION` in contracts; domain imports only types. */
export const INCOME_RETURN_SCHEMA_VERSION = 3;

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
  return isIncomeReturn(r) && r.status === 'posted' && r.deletedAt === null && r.inReports;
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
    if (!incomeReturnCounts(r)) continue;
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
