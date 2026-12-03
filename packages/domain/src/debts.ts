// EP-016: what a debt still owes, and its status (ADR-004, ADR-021). Pure; nothing is stored.
import type {
  CurrencyCode,
  Debt,
  DebtCharge,
  DebtDirection,
  DebtSettlement,
  LocalDate,
  MinorAmount,
  Uuid,
} from '@expense-planner/contracts';
import { checkedAdd, checkedSubtract } from './money.ts';

/** Equals `EP038_DEBT_SCHEMA_VERSION` in contracts; domain imports only types (ADR-009). */
export const EP038_DEBT_SCHEMA_VERSION = 2;

/** Equals `FINANCED_TRANSACTION_SCHEMA_VERSION` in contracts (EP-038, D12). */
export const FINANCED_SCHEMA_VERSION = 4;

/** Principal repaid by the debt's active settlements. */
export function settledOf(debt: Debt, settlements: Iterable<DebtSettlement>): MinorAmount {
  let total = 0;
  for (const s of settlements) {
    if (s.debtId === debt.id && s.status === 'posted') total = checkedAdd(total, s.principalMinor);
  }
  return total;
}

/** What is left of a charge after its rebates (EP-038, Q1); 0 for a voided charge. */
export function chargeRemainingOf(charge: DebtCharge): MinorAmount {
  if (charge.status !== 'posted') return 0;
  let left = charge.amountMinor;
  for (const r of charge.rebates) left = checkedSubtract(left, r.amountMinor);
  return left;
}

/** Charges added to what is owed, after rebates (EP-038, D6). */
export function addedChargesOf(debt: Debt): MinorAmount {
  let total = 0;
  for (const c of debt.charges ?? []) {
    if (c.addedToDebt) total = checkedAdd(total, chargeRemainingOf(c));
  }
  return total;
}

/**
 * What payments go against: the principal plus charges added to the debt (EP-038). A payment
 * carries it as its device saw it, so a change from another device is noticed (ADR-021).
 */
export function debtBasisOf(debt: Debt): MinorAmount {
  return checkedAdd(debt.principalMinor, addedChargesOf(debt));
}

/**
 * Still owed: principal plus charges added to the debt, minus active settlements, minus the
 * current write-off (EP-038, Q2: one figure, payments not split). Never below zero, because every
 * command checks it (ADR-021). A voided debt owes nothing.
 */
export function outstandingOf(debt: Debt, settlements: Iterable<DebtSettlement>): MinorAmount {
  if (debt.status === 'void') return 0;
  const repaid = settledOf(debt, settlements);
  return checkedSubtract(
    checkedSubtract(debtBasisOf(debt), repaid),
    debt.writeOff?.amountMinor ?? 0,
  );
}

/**
 * EP-038 (Q2): a financed purchase's breakdown, from its records. Only figures the records state
 * exactly: payments are never split between principal and charges. Holds:
 * owed = originalObligation + corrections − rebates − repayments − writtenOff.
 */
export interface FinancingBreakdown {
  originalPriceMinor: MinorAmount;
  /** The active down payment, or 0. */
  downPaymentMinor: MinorAmount;
  /** Original price minus the down payment. */
  originalFinancedMinor: MinorAmount;
  /** Charges added to the debt, at their first recorded amounts, active ones only. */
  chargesAddedMinor: MinorAmount;
  /** Charges paid when recorded, after rebates (cash, never part of what is owed). */
  chargesPaidMinor: MinorAmount;
  /** Original financed amount plus charges added. */
  originalObligationMinor: MinorAmount;
  /** Active payments' principal, the down payment left out. */
  repaymentsMinor: MinorAmount;
  rebatesMinor: MinorAmount;
  /** Price corrections, net: current price minus original price (may be negative). */
  correctionsMinor: number;
  writtenOffMinor: MinorAmount;
  owedMinor: MinorAmount;
}

export function financingBreakdownOf(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
): FinancingBreakdown {
  const active = [...settlements].filter((s) => s.debtId === debt.id && s.status === 'posted');
  const down = active.find((s) => s.id === debt.downPaymentSettlementId)?.principalMinor ?? 0;
  const originalPrice = debt.principalCorrections?.[0]?.fromMinor ?? debt.principalMinor;
  let chargesAdded = 0;
  let chargesPaid = 0;
  let rebates = 0;
  for (const c of debt.charges ?? []) {
    if (c.status !== 'posted') continue;
    if (!c.addedToDebt) {
      chargesPaid = checkedAdd(chargesPaid, chargeRemainingOf(c));
      continue;
    }
    chargesAdded = checkedAdd(chargesAdded, c.amountMinor);
    for (const r of c.rebates) rebates = checkedAdd(rebates, r.amountMinor);
  }
  const originalFinanced = checkedSubtract(originalPrice, down);
  return {
    originalPriceMinor: originalPrice,
    downPaymentMinor: down,
    originalFinancedMinor: originalFinanced,
    chargesAddedMinor: chargesAdded,
    chargesPaidMinor: chargesPaid,
    originalObligationMinor: checkedAdd(originalFinanced, chargesAdded),
    repaymentsMinor: checkedSubtract(settledOf(debt, active), down),
    rebatesMinor: rebates,
    correctionsMinor: checkedSubtract(debt.principalMinor, originalPrice),
    writtenOffMinor: debt.status === 'void' ? 0 : (debt.writeOff?.amountMinor ?? 0),
    owedMinor: outstandingOf(debt, active),
  };
}

/** `schemaVersion` a debt is stored at: 2 once it carries any EP-038 field (D12, Q4). */
export function debtSchemaVersion(debt: Debt): number {
  const ep038 =
    debt.sourceTransactionId !== undefined ||
    debt.downPaymentSettlementId !== undefined ||
    debt.charges !== undefined ||
    debt.principalCorrections !== undefined ||
    debt.pastWriteOffs !== undefined ||
    debt.writeOff?.kind !== undefined;
  return ep038 ? Math.max(debt.schemaVersion, EP038_DEBT_SCHEMA_VERSION) : debt.schemaVersion;
}

/** S15 status (blueprint): open, partial, settled, written off or overdue. Derived, never stored. */
export type DebtStatus = 'open' | 'partial' | 'settled' | 'writtenOff' | 'overdue' | 'void';

export function debtStatus(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
  today: LocalDate,
): DebtStatus {
  if (debt.status === 'void') return 'void';
  // EP-038 (Q5): a debt closed by an early settlement with a discount was settled.
  if (debt.writeOff !== null && debt.writeOff.kind !== 'settlementDiscount') return 'writtenOff';
  const outstanding = outstandingOf(debt, settlements);
  if (outstanding === 0) return 'settled';
  if (debt.dueDate !== null && debt.dueDate < today) return 'overdue';
  return outstanding === debtBasisOf(debt) ? 'open' : 'partial';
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
