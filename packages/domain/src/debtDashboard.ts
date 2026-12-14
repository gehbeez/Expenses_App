// EP-057: the S21 Debt & Installment dashboard's figures (ADR-021, "Dashboards keep three figures
// apart"). Pure and read only. Expenses from debts are summed elsewhere from the S03 rows the
// "Debt-related" filter lists (`debtTransactionKinds`), so the list and the figure always agree;
// this module gives the cash and non-cash figures of a period, which S03 cannot list, from the
// debts and their payments. None of them is ever added to another.
import type {
  CurrencyCode,
  Debt,
  DebtDirection,
  DebtSettlement,
  LocalDate,
  MinorAmount,
  Uuid,
} from '@expense-planner/contracts';
import type { Period } from './dashboard.ts';
import { lentChargesPaidOf, settledOf } from './debts.ts';
import { checkedAdd } from './money.ts';

/** What a debt-related income or expense is (ADR-021, ADR-048). */
export type DebtRecordKind = 'purchase' | 'charge' | 'interest';

/**
 * Every transaction a debt names, with its kind: the financed purchase, its charges (paid now or
 * added) and each payment's interest and charge income. Voided ones are kept, as S03 lists them.
 */
export function debtTransactionKinds(
  debts: Iterable<Debt>,
  settlements: Iterable<DebtSettlement>,
): Map<Uuid, DebtRecordKind> {
  const kinds = new Map<Uuid, DebtRecordKind>();
  for (const debt of debts) {
    if (debt.sourceTransactionId !== undefined) kinds.set(debt.sourceTransactionId, 'purchase');
    for (const c of debt.charges ?? []) kinds.set(c.transactionId, 'charge');
  }
  for (const s of settlements) {
    if (s.interestTransactionId !== null) kinds.set(s.interestTransactionId, 'interest');
    if (s.chargeTransactionId !== undefined) kinds.set(s.chargeTransactionId, 'charge');
  }
  return kinds;
}

function inPeriod(date: LocalDate, period: Period): boolean {
  return date >= period.from && date <= period.to;
}

/** Cash a period's debt records moved (ADR-021 "Cash payments"); payments only, never refunds. */
export interface DebtCashFigures {
  /** Money borrowed in cash (`DEBT_BORROW`): a cash inflow, never income or part of cash paid. */
  borrowedMinor: MinorAmount;
  downPaymentsMinor: MinorAmount;
  /** Principal repaid on debts I owe (`DEBT_REPAYMENT_OUT`), the down payments left out. */
  principalRepaidMinor: MinorAmount;
  interestPaidMinor: MinorAmount;
  /** Charges paid when recorded (EP-038, D6), not added to what is owed. */
  chargesPaidMinor: MinorAmount;
  /** The four above. */
  cashPaidMinor: MinorAmount;
  /** Money lent (`DEBT_LEND`). */
  lentMinor: MinorAmount;
  /** Principal received back (`DEBT_REPAYMENT_IN`); charges and interest received are income. */
  principalReceivedMinor: MinorAmount;
}

/** Reductions of what is owed that move no cash and post no income or expense (ADR-048). */
export interface DebtNonCashFigures {
  forgivenMinor: MinorAmount;
  writtenOffMinor: MinorAmount;
  /** EP-038 (Q5): a discount at early settlement, a write-off of its own kind. */
  settlementDiscountMinor: MinorAmount;
  /** Rebates of charges added to a debt I owe (EP-038, Q1). */
  rebatedMinor: MinorAmount;
  /** Charges on money lent waived (ADR-048). */
  waivedMinor: MinorAmount;
  /** Refunds of a financed purchase taken off what is owed (ADR-048). */
  refundedOffDebtMinor: MinorAmount;
}

export interface DebtPeriodFigures {
  cash: DebtCashFigures;
  nonCash: Record<DebtDirection, DebtNonCashFigures>;
}

function zeroNonCash(): DebtNonCashFigures {
  return {
    forgivenMinor: 0,
    writtenOffMinor: 0,
    settlementDiscountMinor: 0,
    rebatedMinor: 0,
    waivedMinor: 0,
    refundedOffDebtMinor: 0,
  };
}

/**
 * One currency's cash and non-cash debt figures for a period of local dates. Voided and deleted
 * debts and payments count for nothing; a cancelled forgiveness and an earlier, reopened
 * write-off neither. Each record counts in one line only.
 */
export function debtPeriodFigures(input: {
  debts: Iterable<Debt>;
  settlements: Iterable<DebtSettlement>;
  currency: CurrencyCode;
  period: Period;
}): DebtPeriodFigures {
  const { currency, period } = input;
  const debts = new Map<Uuid, Debt>();
  for (const d of input.debts) {
    if (d.currency === currency && d.status === 'posted' && d.deletedAt === null)
      debts.set(d.id, d);
  }
  const cash: DebtCashFigures = {
    borrowedMinor: 0,
    downPaymentsMinor: 0,
    principalRepaidMinor: 0,
    interestPaidMinor: 0,
    chargesPaidMinor: 0,
    cashPaidMinor: 0,
    lentMinor: 0,
    principalReceivedMinor: 0,
  };
  const nonCash: Record<DebtDirection, DebtNonCashFigures> = {
    payable: zeroNonCash(),
    receivable: zeroNonCash(),
  };
  const add = (a: number, b: number) => checkedAdd(a, b);
  for (const debt of debts.values()) {
    const payable = debt.direction === 'payable';
    const own = nonCash[debt.direction];
    // A debt with cash posted its movement on its own date, for its principal (EP-016).
    if (debt.movementId !== null && inPeriod(debt.occurredLocalDate, period)) {
      if (payable) cash.borrowedMinor = add(cash.borrowedMinor, debt.principalMinor);
      else cash.lentMinor = add(cash.lentMinor, debt.principalMinor);
    }
    for (const c of debt.charges ?? []) {
      if (c.status !== 'posted') continue;
      if (!c.addedToDebt && inPeriod(c.occurredLocalDate, period)) {
        cash.chargesPaidMinor = add(cash.chargesPaidMinor, c.amountMinor);
      }
      for (const r of c.rebates) {
        if (inPeriod(r.occurredLocalDate, period))
          own.rebatedMinor = add(own.rebatedMinor, r.amountMinor);
      }
    }
    for (const c of debt.lentCharges ?? []) {
      if (c.status !== 'posted') continue;
      for (const w of c.waives) {
        if (inPeriod(w.occurredLocalDate, period))
          own.waivedMinor = add(own.waivedMinor, w.amountMinor);
      }
    }
    for (const f of debt.forgiveness ?? []) {
      if (f.cancelledAt === null && inPeriod(f.occurredLocalDate, period)) {
        own.forgivenMinor = add(own.forgivenMinor, f.amountMinor);
      }
    }
    for (const r of debt.refunds ?? []) {
      if (r.status === 'posted' && inPeriod(r.occurredLocalDate, period)) {
        own.refundedOffDebtMinor = add(own.refundedOffDebtMinor, r.amountMinor);
      }
    }
    const w = debt.writeOff;
    if (w !== null && inPeriod(w.occurredLocalDate, period)) {
      if (w.kind === 'settlementDiscount') {
        own.settlementDiscountMinor = add(own.settlementDiscountMinor, w.amountMinor);
      } else own.writtenOffMinor = add(own.writtenOffMinor, w.amountMinor);
    }
  }
  for (const s of input.settlements) {
    const debt = debts.get(s.debtId);
    if (!debt || s.status !== 'posted' || s.deletedAt !== null) continue;
    if (!inPeriod(s.occurredLocalDate, period)) continue;
    if (debt.direction === 'receivable') {
      cash.principalReceivedMinor = add(cash.principalReceivedMinor, s.principalMinor);
      continue;
    }
    if (s.id === debt.downPaymentSettlementId) {
      cash.downPaymentsMinor = add(cash.downPaymentsMinor, s.principalMinor);
    } else cash.principalRepaidMinor = add(cash.principalRepaidMinor, s.principalMinor);
    cash.interestPaidMinor = add(cash.interestPaidMinor, s.interestMinor ?? 0);
  }
  cash.cashPaidMinor = [
    cash.downPaymentsMinor,
    cash.principalRepaidMinor,
    cash.interestPaidMinor,
    cash.chargesPaidMinor,
  ].reduce(add, 0);
  return { cash, nonCash };
}

/**
 * How much of a debt was paid in cash, beside what is still owed (S21 progress). Forgiveness,
 * write-offs, rebates, waives and refunds off what is owed are never counted as paid: they lower
 * what is owed only, so the bar shows cash paid against cash paid plus what is still owed.
 */
export function debtRepaymentProgress(
  debt: Debt,
  settlements: readonly DebtSettlement[],
  outstandingMinor: MinorAmount,
): { paidMinor: MinorAmount; owedMinor: MinorAmount } {
  return {
    paidMinor: checkedAdd(settledOf(debt, settlements), lentChargesPaidOf(debt, settlements)),
    owedMinor: outstandingMinor,
  };
}
