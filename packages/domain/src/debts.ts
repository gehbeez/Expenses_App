// EP-016: what a debt still owes, and its status (ADR-004, ADR-021). Pure; nothing is stored.
import type {
  CurrencyCode,
  Debt,
  DebtCharge,
  DebtDirection,
  DebtSettlement,
  LentCharge,
  LocalDate,
  MinorAmount,
  Uuid,
} from '@expense-planner/contracts';
import { checkedAdd, checkedSubtract } from './money.ts';

/** Equals `EP038_DEBT_SCHEMA_VERSION` in contracts; domain imports only types (ADR-009). */
export const EP038_DEBT_SCHEMA_VERSION = 2;

/** Equals `FINANCED_TRANSACTION_SCHEMA_VERSION` in contracts (EP-038, D12). */
export const FINANCED_SCHEMA_VERSION = 4;

/** Equal the ADR-048 versions in contracts (EP-104, EP-105). */
export const ADR048_DEBT_SCHEMA_VERSION = 3;
/** EP-117 (ADR-054): a debt that finances an asset; matches contracts. */
export const EP117_DEBT_SCHEMA_VERSION = 4;
export const ADR048_REFUND_SCHEMA_VERSION = 2;
export const ADR048_SETTLEMENT_SCHEMA_VERSION = 2;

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

/** What a charge on money lent adds to what is owed: its amount less waives (ADR-048). */
export function lentChargeAmountOf(charge: LentCharge): MinorAmount {
  if (charge.status !== 'posted') return 0;
  let left = charge.amountMinor;
  for (const w of charge.waives) left = checkedSubtract(left, w.amountMinor);
  return left;
}

/** Charges on money lent, after waives (ADR-048). */
export function lentChargesOf(debt: Debt): MinorAmount {
  let total = 0;
  for (const c of debt.lentCharges ?? []) total = checkedAdd(total, lentChargeAmountOf(c));
  return total;
}

/** Active refunds of a financed purchase taken off what is owed (ADR-048). */
export function debtRefundsOf(debt: Debt): MinorAmount {
  let total = 0;
  for (const r of debt.refunds ?? []) {
    if (r.status === 'posted') total = checkedAdd(total, r.amountMinor);
  }
  return total;
}

/** Active forgiveness (ADR-048); cancelled ones are kept but count for nothing. */
export function forgivenOf(debt: Debt): MinorAmount {
  let total = 0;
  for (const f of debt.forgiveness ?? []) {
    if (f.cancelledAt === null) total = checkedAdd(total, f.amountMinor);
  }
  return total;
}

/**
 * What payments go against: the principal plus charges added to the debt (EP-038) and charges on
 * money lent, less refunds off what is owed and forgiveness (ADR-048). A payment carries it as
 * its device saw it, so a change from another device is noticed (ADR-021).
 */
export function debtBasisOf(debt: Debt): MinorAmount {
  return checkedSubtract(
    checkedSubtract(
      checkedAdd(checkedAdd(debt.principalMinor, addedChargesOf(debt)), lentChargesOf(debt)),
      debtRefundsOf(debt),
    ),
    forgivenOf(debt),
  );
}

/** The charge parts of the debt's active payments received (ADR-048, A1). */
export function lentChargesPaidOf(debt: Debt, settlements: Iterable<DebtSettlement>): MinorAmount {
  let total = 0;
  for (const s of settlements) {
    if (s.debtId === debt.id && s.status === 'posted')
      total = checkedAdd(total, s.chargeMinor ?? 0);
  }
  return total;
}

/** Charges on money lent still unpaid (ADR-048): after waives and the charge parts paid. */
export function lentChargesUnpaidOf(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
): MinorAmount {
  return checkedSubtract(lentChargesOf(debt), lentChargesPaidOf(debt, settlements));
}

/** The order charges on money lent are paid in: oldest first (ADR-048, A1). */
function byDate(a: LentCharge, b: LentCharge): number {
  if (a.occurredAt !== b.occurredAt) return a.occurredAt < b.occurredAt ? -1 : 1;
  if (a.recordedAt !== b.recordedAt) return a.recordedAt < b.recordedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface LentChargeState {
  charge: LentCharge;
  /** Amount less waives (0 when cancelled). */
  amountMinor: MinorAmount;
  paidMinor: MinorAmount;
  unpaidMinor: MinorAmount;
}

/**
 * ADR-048 (A1): each charge on money lent with what is paid of it. The charge parts of payments
 * fill the charges oldest first; derived on read, never stored.
 */
export function lentChargeStates(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
): LentChargeState[] {
  let paid = lentChargesPaidOf(debt, settlements);
  return [...(debt.lentCharges ?? [])].sort(byDate).map((charge) => {
    const amount = lentChargeAmountOf(charge);
    const share = Math.min(amount, paid);
    paid = checkedSubtract(paid, share);
    return {
      charge,
      amountMinor: amount,
      paidMinor: share,
      unpaidMinor: checkedSubtract(amount, share),
    };
  });
}

/**
 * Still owed: principal plus charges added to the debt, minus active settlements, minus the
 * current write-off (EP-038, Q2: one figure, payments not split). Never below zero, because every
 * command checks it (ADR-021). A voided debt owes nothing.
 */
export function outstandingOf(debt: Debt, settlements: Iterable<DebtSettlement>): MinorAmount {
  if (debt.status === 'void') return 0;
  const list = [...settlements];
  const repaid = checkedAdd(settledOf(debt, list), lentChargesPaidOf(debt, list));
  return checkedSubtract(
    checkedSubtract(debtBasisOf(debt), repaid),
    debt.writeOff?.amountMinor ?? 0,
  );
}

/**
 * What is owed apart from charges on money lent (ADR-048): the part a payment's principal and a
 * forgiveness may take (A2). Equals `outstandingOf` for a debt without such charges.
 */
export function principalOwedOf(debt: Debt, settlements: Iterable<DebtSettlement>): MinorAmount {
  const list = [...settlements];
  return checkedSubtract(outstandingOf(debt, list), lentChargesUnpaidOf(debt, list));
}

/** One dated change of what is owed, for the timeline check (ADR-048). */
interface OwedEvent {
  at: string;
  deltaMinor: number;
  /** Set on a payment's event, so S15 can show what was owed after it. */
  settlementId?: Uuid;
}

/**
 * ADR-048: what is owed after each dated event of the debt, oldest first: the principal at the
 * start (corrections restate it), charges added and lent on their dates, rebates, waives,
 * payments, refunds off what is owed, forgiveness and the write-off on theirs. At one time,
 * increases come before decreases.
 */
export function owedTimeline(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
): { at: string; owedMinor: MinorAmount; settlementId?: Uuid }[] {
  const events: OwedEvent[] = [];
  for (const c of debt.charges ?? []) {
    if (!c.addedToDebt || c.status !== 'posted') continue;
    events.push({ at: c.occurredAt, deltaMinor: c.amountMinor });
    for (const r of c.rebates) events.push({ at: r.occurredAt, deltaMinor: -r.amountMinor });
  }
  for (const c of debt.lentCharges ?? []) {
    if (c.status !== 'posted') continue;
    events.push({ at: c.occurredAt, deltaMinor: c.amountMinor });
    for (const w of c.waives) events.push({ at: w.occurredAt, deltaMinor: -w.amountMinor });
  }
  for (const s of settlements) {
    if (s.debtId !== debt.id || s.status !== 'posted') continue;
    events.push({
      at: s.occurredAt,
      deltaMinor: -checkedAdd(s.principalMinor, s.chargeMinor ?? 0),
      settlementId: s.id,
    });
  }
  for (const r of debt.refunds ?? []) {
    if (r.status === 'posted') events.push({ at: r.occurredAt, deltaMinor: -r.amountMinor });
  }
  for (const f of debt.forgiveness ?? []) {
    if (f.cancelledAt === null) events.push({ at: f.occurredAt, deltaMinor: -f.amountMinor });
  }
  if (debt.writeOff) {
    events.push({ at: debt.writeOff.occurredAt, deltaMinor: -debt.writeOff.amountMinor });
  }
  events.sort((a, b) =>
    a.at !== b.at ? (a.at < b.at ? -1 : 1) : Math.sign(b.deltaMinor) - Math.sign(a.deltaMinor),
  );
  let owed = debt.principalMinor;
  const points: { at: string; owedMinor: MinorAmount; settlementId?: Uuid }[] = [
    { at: debt.occurredAt, owedMinor: owed },
  ];
  for (const e of events) {
    owed = checkedAdd(owed, e.deltaMinor);
    points.push(
      e.settlementId === undefined
        ? { at: e.at, owedMinor: owed }
        : { at: e.at, owedMinor: owed, settlementId: e.settlementId },
    );
  }
  return points;
}

/**
 * ADR-048: the lowest amount owed at or after `from` (a UTC time), so a backdated reduction can
 * be refused when it would take what is owed below zero on any later date.
 */
export function lowestOwedFrom(
  debt: Debt,
  settlements: Iterable<DebtSettlement>,
  from: string,
): MinorAmount {
  let lowest = Number.POSITIVE_INFINITY;
  for (const p of owedTimeline(debt, settlements)) {
    if (p.at >= from && p.owedMinor < lowest) lowest = p.owedMinor;
  }
  return lowest === Number.POSITIVE_INFINITY ? outstandingOf(debt, settlements) : lowest;
}

/** True when a debt carries an ADR-048 field, so the timeline check applies to its changes. */
export function hasAdr048Fields(debt: Debt): boolean {
  return (
    debt.refunds !== undefined || debt.forgiveness !== undefined || debt.lentCharges !== undefined
  );
}

/**
 * EP-038 (Q2): a financed purchase's breakdown, from its records. Only figures the records state
 * exactly: payments are never split between principal and charges. Holds:
 * owed = originalObligation + corrections − rebates − refundsOffDebt − forgiven − repayments −
 * writtenOff (ADR-048 adds refunds off what is owed and forgiveness).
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
  /** ADR-048: active refunds of the purchase taken off what is owed. */
  refundsOffDebtMinor: MinorAmount;
  /** ADR-048: active forgiveness. */
  forgivenMinor: MinorAmount;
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
    refundsOffDebtMinor: debtRefundsOf(debt),
    forgivenMinor: forgivenOf(debt),
    correctionsMinor: checkedSubtract(debt.principalMinor, originalPrice),
    writtenOffMinor: debt.status === 'void' ? 0 : (debt.writeOff?.amountMinor ?? 0),
    owedMinor: outstandingOf(debt, active),
  };
}

/**
 * `schemaVersion` a debt is stored at: 2 once it carries any EP-038 field (D12, Q4), 3 once it
 * carries an ADR-048 one.
 */
export function debtSchemaVersion(debt: Debt): number {
  const ep038 =
    debt.sourceTransactionId !== undefined ||
    debt.downPaymentSettlementId !== undefined ||
    debt.charges !== undefined ||
    debt.principalCorrections !== undefined ||
    debt.pastWriteOffs !== undefined ||
    debt.writeOff?.kind !== undefined;
  if (debt.sourceAssetId !== undefined) {
    return Math.max(debt.schemaVersion, EP117_DEBT_SCHEMA_VERSION);
  }
  if (hasAdr048Fields(debt)) return Math.max(debt.schemaVersion, ADR048_DEBT_SCHEMA_VERSION);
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
