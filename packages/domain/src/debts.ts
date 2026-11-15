// EP-016: what a debt still owes, and its status (ADR-004, ADR-021). Pure; nothing is stored.
import type {
  CurrencyCode,
  Debt,
  DebtDirection,
  DebtSettlement,
  LocalDate,
  MinorAmount,
  Uuid,
} from '@expense-planner/contracts';
import { checkedAdd, checkedSubtract } from './money.ts';

/** Principal repaid by the debt's active settlements. */
export function settledOf(debt: Debt, settlements: Iterable<DebtSettlement>): MinorAmount {
  let total = 0;
  for (const s of settlements) {
    if (s.debtId === debt.id && s.status === 'posted') total = checkedAdd(total, s.principalMinor);
  }
  return total;
}

/**
 * Still owed: principal minus active settlements minus any write-off. Never below zero, because
 * every command checks it (ADR-021). A voided debt owes nothing.
 */
export function outstandingOf(debt: Debt, settlements: Iterable<DebtSettlement>): MinorAmount {
  if (debt.status === 'void') return 0;
  const repaid = settledOf(debt, settlements);
  return checkedSubtract(
    checkedSubtract(debt.principalMinor, repaid),
    debt.writeOff?.amountMinor ?? 0,
  );
}

/** S15 status (blueprint): open, partial, settled, written off or overdue. Derived, never stored. */
export type DebtStatus = 'open' | 'partial' | 'settled' | 'writtenOff' | 'overdue' | 'void';

export function debtStatus(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
  today: LocalDate,
): DebtStatus {
  if (debt.status === 'void') return 'void';
  if (debt.writeOff !== null) return 'writtenOff';
  const outstanding = outstandingOf(debt, settlements);
  if (outstanding === 0) return 'settled';
  if (debt.dueDate !== null && debt.dueDate < today) return 'overdue';
  return outstanding === debt.principalMinor ? 'open' : 'partial';
}

/** True while something is still owed and not written off. */
export function isOpenDebt(debt: Debt, settlements: Iterable<DebtSettlement>): boolean {
  return debt.status === 'posted' && outstandingOf(debt, settlements) > 0;
}

export interface DebtTotal {
  currency: CurrencyCode;
  direction: DebtDirection;
  outstandingMinor: MinorAmount;
  count: number;
}

/**
 * Outstanding amounts by currency and direction, open debts only (S15 totals, S02 widget). Per
 * currency: amounts are never converted (ADR-001).
 */
export function debtTotals(
  debts: Iterable<Debt>,
  settlements: readonly DebtSettlement[],
): DebtTotal[] {
  const byDebt = new Map<Uuid, DebtSettlement[]>();
  for (const s of settlements) byDebt.set(s.debtId, [...(byDebt.get(s.debtId) ?? []), s]);
  const totals = new Map<string, DebtTotal>();
  for (const debt of debts) {
    const outstanding = outstandingOf(debt, byDebt.get(debt.id) ?? []);
    if (debt.status !== 'posted' || debt.deletedAt !== null || outstanding === 0) continue;
    const key = `${debt.currency}|${debt.direction}`;
    const total = totals.get(key) ?? {
      currency: debt.currency,
      direction: debt.direction,
      outstandingMinor: 0,
      count: 0,
    };
    totals.set(key, {
      ...total,
      outstandingMinor: checkedAdd(total.outstandingMinor, outstanding),
      count: total.count + 1,
    });
  }
  return [...totals.values()].sort(
    (a, b) => a.currency.localeCompare(b.currency) || a.direction.localeCompare(b.direction),
  );
}
