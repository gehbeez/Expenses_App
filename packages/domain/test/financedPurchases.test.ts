// EP-038 PR A: financed purchases, debt charges, rebates, corrections, early settlement and
// write-off history (ADR-021, ADR-030; plan sections 3 to 5, 9 and 15).
import { describe, expect, it } from 'vitest';
import type { Debt, LedgerCommand, Transaction } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  countsInReports,
  debtBasisOf,
  debtStatus,
  emptyLedger,
  financingBreakdownOf,
  outstandingOf,
  settledOf,
  walletBalance,
  type LedgerState,
  type ReportingOptions,
} from '../src/index.ts';
import { WHEN, command, opening, sequentialIds, uuid, wallet } from './ledgerFixtures.ts';

const CASH = uuid(1);
const CARD = uuid(2);
const USD = uuid(3);
const PHONE = uuid(0x1000);
const DEBT = uuid(0x1001);
const CATEGORY = uuid(0x900);
const FEES = uuid(0x901);
const START = 1_000_000;
const ids = sequentialIds();
const EXCLUDED_OFF: ReportingOptions = { includeBalanceExcluded: false };

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(`${c.type}: ${result.outcome.message}`);
  return result.state;
}

function rejection(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  expect(result.state).toBe(state);
  return result.outcome.message;
}

function rejectionCode(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  return result.outcome.code;
}

const start = (): LedgerState =>
  apply(
    apply(emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR'), wallet(3, 'USD')]), opening(1, START)),
    opening(2, 0),
  );

/** A day of December 2026, 09:00 Riyadh time. */
const day = (d: number) => {
  const dd = String(d).padStart(2, '0');
  return {
    occurredAt: `2026-12-${dd}T06:00:00.000Z`,
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: `2026-12-${dd}`,
  };
};

let next = 0x2000;
const fresh = () => uuid(next++);

type Charge = Extract<LedgerCommand, { type: 'debt.addCharge' }>['payload']['charge'];
const charge = (
  amountMinor: number,
  addedToDebt: boolean,
  extra: Partial<Charge> = {},
): Charge => ({
  chargeId: fresh(),
  transactionId: fresh(),
  kind: 'administrative',
  amountMinor,
  addedToDebt,
  walletId: CASH,
  categoryId: FEES,
  note: null,
  ...extra,
});

const buy = (
  extra: Partial<Extract<LedgerCommand, { type: 'financedPurchase.create' }>['payload']> = {},
) =>
  command('financedPurchase.create', {
    transactionId: PHONE,
    debtId: DEBT,
    walletId: CASH,
    categoryId: CATEGORY,
    amountMinor: 120000,
    note: 'Phone',
    priority: null,
    personId: null,
    counterpartyName: 'Phone shop',
    dueDate: null,
    debtNote: null,
    downPayment: null,
    charges: [],
    ...WHEN,
    ...extra,
  });

const downPayment = (amountMinor: number) => ({
  settlementId: fresh(),
  movementId: fresh(),
  walletId: CASH,
  amountMinor,
});

const pay = (
  principalMinor: number,
  interestMinor: number,
  when = WHEN,
  extra: Record<string, unknown> = {},
) =>
  command('debt.settle', {
    settlementId: fresh(),
    debtId: DEBT,
    walletId: CASH,
    movementId: fresh(),
    principalMinor,
    interest:
      interestMinor === 0
        ? null
        : { transactionId: fresh(), amountMinor: interestMinor, categoryId: FEES },
    excess: null,
    note: null,
    ...when,
    ...extra,
  });

const debtOf = (s: LedgerState): Debt => s.debts.get(DEBT)!;
const owed = (s: LedgerState) => outstandingOf(debtOf(s), s.debtSettlements.values());
const repaid = (s: LedgerState) => settledOf(debtOf(s), s.debtSettlements.values());
const purchaseOf = (s: LedgerState): Transaction => s.transactions.get(PHONE)!;
const cashPaid = (s: LedgerState) =>
  START - walletBalance(s.entries, CASH) - walletBalance(s.entries, CARD);

/** Expenses as reports count them, with balance-excluded entries left out of reports. */
function expensesReported(s: LedgerState, options = EXCLUDED_OFF): number {
  let total = 0;
  for (const t of s.transactions.values()) {
    if (t.kind === 'expense' && countsInReports(t, options)) total += t.amountMinor;
  }
  return total;
}

/**
 * The ADR-021 invariant (plan, section 3): expenses recognized (price, charges after rebates,
 * interest paid) = cash paid + amount owed + amount written off. Every expense in these tests
 * belongs to the debt, so all reported expenses are recognized ones.
 */
function expectInvariant(s: LedgerState): void {
  const debt = debtOf(s);
  if (debt.status === 'void') {
    expect(expensesReported(s)).toBe(0);
    expect(cashPaid(s)).toBe(0);
    return;
  }
  expect(owed(s)).toBeGreaterThanOrEqual(0);
  expect(expensesReported(s)).toBe(cashPaid(s) + owed(s) + (debt.writeOff?.amountMinor ?? 0));
  const b = financingBreakdownOf(debt, s.debtSettlements.values());
  expect(b.owedMinor).toBe(
    b.originalObligationMinor +
      b.correctionsMinor -
      b.rebatesMinor -
      b.repaymentsMinor -
      b.writtenOffMinor,
  );
}

describe('ADR-021 worked example: a 1,200 phone, 200 down, ten payments of 100 + 10', () => {
  it('recognizes the price once, in the purchase month, and interest when paid', () => {
    let s = apply(start(), buy({ downPayment: downPayment(20000) }));
    const purchase = purchaseOf(s);
    expect(purchase.affectsBalance).toBe(false);
    expect(purchase.inReports).toBe(true);
    expect(purchase.financedByDebtId).toBe(DEBT);
    expect(purchase.schemaVersion).toBe(4);
    expect(debtOf(s).schemaVersion).toBe(2);
    expect(debtOf(s).direction).toBe('payable');
    expect(debtOf(s).currency).toBe('SAR');
    // The purchase moves no wallet; the down payment does, and is no expense.
    expect(cashPaid(s)).toBe(20000);
    expect(expensesReported(s)).toBe(120000);
    // It counts even with balance-excluded entries left out of reports (ADR-021).
    expect(expensesReported(s, { includeBalanceExcluded: true })).toBe(120000);
    expect(owed(s)).toBe(100000);
    expectInvariant(s);
    for (let i = 1; i <= 10; i++) {
      s = apply(s, pay(10000, 1000, day(i)));
      expectInvariant(s);
    }
    expect(cashPaid(s)).toBe(130000);
    expect(expensesReported(s)).toBe(130000);
    expect(owed(s)).toBe(0);
    expect(debtStatus(debtOf(s), s.debtSettlements.values(), '2026-12-31')).toBe('settled');
    const b = financingBreakdownOf(debtOf(s), s.debtSettlements.values());
    expect(b).toMatchObject({
      originalPriceMinor: 120000,
      downPaymentMinor: 20000,
      originalFinancedMinor: 100000,
      originalObligationMinor: 100000,
      repaymentsMinor: 100000,
      owedMinor: 0,
    });
  });

  it('a zero-interest purchase with no down payment', () => {
    let s = apply(start(), buy());
    expect(cashPaid(s)).toBe(0);
    expect(owed(s)).toBe(120000);
    for (let i = 1; i <= 4; i++) s = apply(s, pay(30000, 0, day(i)));
    expect(owed(s)).toBe(0);
    expect(expensesReported(s)).toBe(120000);
    expectInvariant(s);
  });

  it('posts everything in one command and a retry posts nothing more', () => {
    const c = buy({ downPayment: downPayment(20000), charges: [charge(5000, false)] });
    const s = apply(start(), c);
    const again = applyLedgerCommand(s, c, ids);
    expect(again.replayed).toBe(true);
    expect(again.state.entries).toHaveLength(s.entries.length);
  });

  it("takes the wallet's currency; refuses a down payment of the whole price or in another currency", () => {
    expect(debtOf(apply(start(), buy({ walletId: USD }))).currency).toBe('USD');
    expect(rejection(start(), buy({ downPayment: downPayment(120000) }))).toBe(
      'debt:downPaymentTooLarge',
    );
    expect(rejection(start(), buy({ charges: [charge(100, false, { walletId: USD })] }))).toBe(
      'debt:currency',
    );
    expect(rejection(start(), buy({ downPayment: { ...downPayment(1000), walletId: USD } }))).toBe(
      'debt:currency',
    );
  });
});

describe('charges (D6)', () => {
  it('a charge paid now moves the wallet; one added to the debt raises what is owed; each counts once', () => {
    const paidNow = charge(3000, false);
    const added = charge(6000, true);
    let s = apply(start(), buy({ charges: [paidNow, added] }));
    expect(cashPaid(s)).toBe(3000);
    expect(owed(s)).toBe(126000);
    expect(expensesReported(s)).toBe(129000);
    const addedExpense = s.transactions.get(added.transactionId)!;
    expect(addedExpense.affectsBalance).toBe(false);
    expect(addedExpense.financedByDebtId).toBe(DEBT);
    expect(addedExpense.debtCharge).toEqual({ debtId: DEBT, chargeId: added.chargeId });
    expect(s.transactions.get(paidNow.transactionId)!.financedByDebtId).toBeUndefined();
    expectInvariant(s);
    // Payments never repeat the charge as an expense.
    s = apply(s, pay(126000, 0));
    expect(expensesReported(s)).toBe(129000);
    expectInvariant(s);
  });

  it('adds a late payment fee later, and can void a charge entered by mistake', () => {
    let s = apply(start(), buy());
    const late = { ...charge(2500, true), kind: 'latePayment' as const };
    s = apply(
      s,
      command('debt.addCharge', { debtId: DEBT, charge: late, ...day(5) }, { expectedVersion: 0 }),
    );
    expect(owed(s)).toBe(122500);
    expect(debtOf(s).charges?.[0]?.kind).toBe('latePayment');
    expectInvariant(s);
    s = apply(
      s,
      command('debt.voidCharge', { debtId: DEBT, chargeId: late.chargeId }, { expectedVersion: 1 }),
    );
    expect(owed(s)).toBe(120000);
    expect(s.transactions.get(late.transactionId)!.status).toBe('void');
    expectInvariant(s);
  });

  it('refuses a charge on money lent (Q6), and voiding a charge that payments already covered', () => {
    let lent = apply(
      start(),
      command('debt.open', {
        debtId: DEBT,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Khalid',
        principalMinor: 10000,
        currency: 'SAR',
        cash: null,
        dueDate: null,
        note: null,
        ...WHEN,
      }),
    );
    expect(
      rejection(
        lent,
        command(
          'debt.addCharge',
          { debtId: DEBT, charge: charge(100, true), ...WHEN },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('debt:chargeReceivable');
    lent = start();
    const added = charge(6000, true);
    let s = apply(lent, buy({ charges: [added] }));
    s = apply(s, pay(126000, 0));
    expect(
      rejection(
        s,
        command(
          'debt.voidCharge',
          { debtId: DEBT, chargeId: added.chargeId },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('debt:belowSettled');
  });

  it('a charge transaction changes only through its debt', () => {
    const added = charge(6000, true);
    const s = apply(start(), buy({ charges: [added] }));
    const t = s.transactions.get(added.transactionId)!;
    expect(
      rejection(
        s,
        command('transaction.void', { transactionId: t.id }, { expectedVersion: t.version }),
      ),
    ).toBe('debt:chargeProtected');
  });
});

describe('charge rebates (Q1)', () => {
  const added = charge(10000, true, { kind: 'financing' });
  const rebate = (amountMinor: number, extra: Record<string, unknown> = {}) =>
    command(
      'debt.rebateCharge',
      {
        debtId: DEBT,
        chargeId: added.chargeId,
        rebateId: fresh(),
        amountMinor,
        expectedRepaidMinor: 0,
        ...day(20),
        ...extra,
      },
      { expectedVersion: 0 },
    );

  it('lowers the expense and the amount owed by the same amount, with no wallet movement', () => {
    let s = apply(start(), buy({ charges: [added] }));
    const entries = s.entries.length;
    s = apply(s, rebate(4000));
    expect(cashPaid(s)).toBe(0);
    expect(owed(s)).toBe(126000);
    expect(expensesReported(s)).toBe(126000);
    // The charge keeps its first amount and lists the rebate apart.
    const kept = debtOf(s).charges![0]!;
    expect(kept.amountMinor).toBe(10000);
    expect(kept.rebates).toHaveLength(1);
    expect(kept.rebates[0]?.occurredLocalDate).toBe('2026-12-20');
    // A reversal and a replacement, both on the charge's own date (its month's reports).
    const t = s.transactions.get(added.transactionId)!;
    expect(t.amountMinor).toBe(6000);
    expect(t.occurredLocalDate).toBe(WHEN.occurredLocalDate);
    expect(s.entries.length).toBe(entries + 2);
    expect(s.entries.slice(-2).every((e) => e.occurredLocalDate === WHEN.occurredLocalDate)).toBe(
      true,
    );
    expectInvariant(s);
  });

  it('a full rebate voids the charge expense', () => {
    let s = apply(start(), buy({ charges: [added] }));
    s = apply(s, rebate(10000));
    expect(s.transactions.get(added.transactionId)!.status).toBe('void');
    expect(owed(s)).toBe(120000);
    expectInvariant(s);
  });

  it('never exceeds what is left of the charge, nor what is owed', () => {
    let s = apply(start(), buy({ charges: [added] }));
    s = apply(s, rebate(7000));
    expect(rejection(s, { ...rebate(3001), expectedVersion: 1 })).toBe('debt:rebateTooLarge');
    s = apply(start(), buy({ charges: [added] }));
    s = apply(s, pay(125000, 0));
    expect(rejection(s, rebate(6000, { expectedRepaidMinor: 125000 }))).toBe('debt:rebateTooLarge');
  });

  it('only a charge added to the debt', () => {
    const paidNow = charge(5000, false);
    const s = apply(start(), buy({ charges: [paidNow] }));
    expect(
      rejection(
        s,
        command(
          'debt.rebateCharge',
          {
            debtId: DEBT,
            chargeId: paidNow.chargeId,
            rebateId: fresh(),
            amountMinor: 100,
            expectedRepaidMinor: 0,
            ...WHEN,
          },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('debt:rebateNotAllowed');
  });

  it('a payment from another device in between sends the rebate to review', () => {
    let s = apply(start(), buy({ charges: [added] }));
    s = apply(s, pay(1000, 0));
    expect(rejectionCode(s, rebate(1000))).toBe('VERSION_CONFLICT');
  });

  it('a retried rebate applies once', () => {
    let s = apply(start(), buy({ charges: [added] }));
    const c = rebate(2000);
    s = apply(s, c);
    const again = applyLedgerCommand(s, c, ids);
    expect(again.replayed).toBe(true);
    expect(owed(again.state)).toBe(128000);
  });
});

describe('price correction (ADR-021)', () => {
  const correct = (amountMinor: number, expectedRepaidMinor: number, version: number) =>
    command(
      'financedPurchase.correct',
      {
        transactionId: PHONE,
        correctionId: fresh(),
        amountMinor,
        expectedRepaidMinor,
        ...day(15),
      },
      { expectedVersion: version },
    );

  it('reverses and replaces the purchase, keeps its date, and moves what is owed', () => {
    let s = apply(start(), buy({ downPayment: downPayment(20000) }));
    s = apply(s, pay(30000, 0, day(2)));
    s = apply(s, correct(110000, 50000, 0));
    const purchase = purchaseOf(s);
    expect(purchase.amountMinor).toBe(110000);
    expect(purchase.version).toBe(1);
    expect(purchase.occurredLocalDate).toBe(WHEN.occurredLocalDate);
    expect(purchase.financedByDebtId).toBe(DEBT);
    expect(owed(s)).toBe(60000);
    expect(cashPaid(s)).toBe(50000);
    const debt = debtOf(s);
    expect(debt.principalCorrections).toEqual([
      expect.objectContaining({ fromMinor: 120000, toMinor: 110000 }),
    ]);
    const b = financingBreakdownOf(debt, s.debtSettlements.values());
    expect(b.originalPriceMinor).toBe(120000);
    expect(b.correctionsMinor).toBe(-10000);
    expectInvariant(s);
    s = apply(s, correct(130000, 50000, 1));
    expect(owed(s)).toBe(80000);
    expectInvariant(s);
  });

  it('never below the principal repaid; never the same amount; a crossing payment goes to review', () => {
    let s = apply(start(), buy({ downPayment: downPayment(20000) }));
    s = apply(s, pay(30000, 0));
    expect(rejection(s, correct(49999, 50000, 0))).toBe('debt:belowSettled');
    expect(rejection(s, correct(120000, 50000, 0))).toBe('debt:nothingToCorrect');
    expect(rejectionCode(s, correct(100000, 20000, 0))).toBe('VERSION_CONFLICT');
    s = apply(s, correct(50000, 50000, 0));
    expect(owed(s)).toBe(0);
    expectInvariant(s);
  });
});

describe('blocks on a financed purchase (plan, section 5)', () => {
  const revise = (s: LedgerState, extra: Record<string, unknown>) => {
    const p = purchaseOf(s);
    return command(
      'transaction.revise',
      {
        transactionId: p.id,
        kind: 'expense',
        walletId: p.walletId,
        categoryId: p.categoryId,
        amountMinor: p.amountMinor,
        note: p.note,
        priority: p.priority,
        affectsBalance: false,
        inReports: true,
        ...WHEN,
        ...extra,
      },
      { expectedVersion: p.version },
    );
  };

  it('no amount or flag change; the date only up to the first payment', () => {
    let s = apply(start(), buy());
    expect(rejection(s, revise(s, { amountMinor: 1 }))).toBe('debt:purchaseAmount');
    expect(rejection(s, revise(s, { affectsBalance: true }))).toBe('debt:purchaseFlags');
    expect(rejection(s, revise(s, { inReports: false }))).toBe('debt:purchaseFlags');
    s = apply(s, pay(1000, 0, day(5)));
    expect(rejection(s, revise(s, day(6)))).toBe('debt:purchaseDateAfterPayment');
    s = apply(s, revise(s, day(4)));
    expect(purchaseOf(s).occurredLocalDate).toBe('2026-12-04');
    // The debt keeps the purchase's date; no payment may come before it.
    expect(debtOf(s).occurredLocalDate).toBe('2026-12-04');
    expect(rejection(s, pay(1000, 0, day(3)))).toBe('debt:paymentBeforePurchase');
    expect(purchaseOf(s).financedByDebtId).toBe(DEBT);
    expect(purchaseOf(s).schemaVersion).toBe(4);
    expectInvariant(s);
  });

  it('a category or note change posts nothing; no split', () => {
    let s = apply(start(), buy());
    const entries = s.entries.length;
    s = apply(
      s,
      command(
        'transaction.annotate',
        { transactionId: PHONE, categoryId: FEES, note: 'New note', priority: null },
        { expectedVersion: 0 },
      ),
    );
    expect(s.entries).toHaveLength(entries);
    expect(purchaseOf(s).schemaVersion).toBe(4);
    expect(
      rejection(
        s,
        command(
          'transaction.annotate',
          {
            transactionId: PHONE,
            categoryId: null,
            allocations: [
              { categoryId: CATEGORY, amountMinor: 60000, note: null },
              { categoryId: FEES, amountMinor: 60000, note: null },
            ],
            note: null,
            priority: null,
          },
          { expectedVersion: 1 },
        ),
      ),
    ).toBe('debt:purchaseSplit');
  });

  it('no void while a payment is active; without one, the void takes the debt and charges', () => {
    const added = charge(6000, true);
    const paidNow = charge(1000, false);
    let s = apply(start(), buy({ charges: [added, paidNow], downPayment: downPayment(20000) }));
    const voidIt = command('transaction.void', { transactionId: PHONE }, { expectedVersion: 0 });
    expect(rejection(s, voidIt)).toBe('debt:purchaseHasPayments');
    const down = debtOf(s).downPaymentSettlementId!;
    s = apply(s, command('debt.voidSettlement', { settlementId: down }, { expectedVersion: 0 }));
    s = apply(s, voidIt);
    expect(purchaseOf(s).status).toBe('void');
    expect(debtOf(s).status).toBe('void');
    expect(debtOf(s).charges?.every((k) => k.status === 'void')).toBe(true);
    expect(s.transactions.get(added.transactionId)!.status).toBe('void');
    expect(s.transactions.get(paidNow.transactionId)!.status).toBe('void');
    expectInvariant(s);
  });

  it('the debt cannot be voided or revised on its own; no refund on the purchase', () => {
    const s = apply(start(), buy());
    expect(rejection(s, command('debt.void', { debtId: DEBT }, { expectedVersion: 0 }))).toBe(
      'debt:purchaseLinked',
    );
    expect(
      rejection(
        s,
        command(
          'debt.revise',
          { debtId: DEBT, principalMinor: 1000, cash: null, ...WHEN },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('debt:purchaseLinked');
    expect(
      rejection(
        s,
        command('refund.record', {
          refundId: fresh(),
          walletId: CASH,
          amountMinor: 1000,
          originalTransactionId: PHONE,
          categoryId: null,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
          note: null,
          ...day(3),
        }),
      ),
    ).toBe('refund:financed');
  });

  it('overpayment stays blocked, charges included', () => {
    const s = apply(start(), buy({ charges: [charge(6000, true)] }));
    expect(rejection(s, pay(126001, 0))).toBe('debt:overpayment');
    expectInvariant(apply(s, pay(126000, 0)));
  });

  it('a payment made against an older amount owed goes to review', () => {
    let s = apply(start(), buy());
    expect(debtBasisOf(debtOf(s))).toBe(120000);
    expect(rejectionCode(s, pay(1000, 0, WHEN, { expectedBasisMinor: 110000 }))).toBe(
      'VERSION_CONFLICT',
    );
    s = apply(s, pay(1000, 0, WHEN, { expectedBasisMinor: 120000 }));
    expect(owed(s)).toBe(119000);
  });
});

describe('early settlement (D4, Q5)', () => {
  const added = charge(10000, true, { kind: 'financing' });
  const settle = (
    s: LedgerState,
    principalMinor: number,
    rebates: { amountMinor: number }[],
    discount: number,
    fee = 0,
  ) =>
    command(
      'debt.settleEarly',
      {
        settlementId: fresh(),
        debtId: DEBT,
        walletId: CASH,
        movementId: fresh(),
        principalMinor,
        interest: fee === 0 ? null : { transactionId: fresh(), amountMinor: fee, categoryId: FEES },
        rebates: rebates.map((r) => ({
          chargeId: added.chargeId,
          rebateId: fresh(),
          amountMinor: r.amountMinor,
        })),
        discount: discount === 0 ? null : { amountMinor: discount, reason: 'Paid early' },
        note: null,
        expectedRepaidMinor: repaid(s),
        ...day(25),
      },
      { expectedVersion: debtOf(s).version },
    );

  it('payment, rebate, discount and fee in one command; the purchase stays as it was', () => {
    let s = apply(start(), buy({ charges: [added], downPayment: downPayment(20000) }));
    s = apply(s, pay(30000, 0, day(2)));
    expect(owed(s)).toBe(80000);
    s = apply(s, settle(s, 70000, [{ amountMinor: 6000 }], 4000, 500));
    expect(owed(s)).toBe(0);
    expect(purchaseOf(s).amountMinor).toBe(120000);
    expect(purchaseOf(s).version).toBe(0);
    const debt = debtOf(s);
    expect(debt.writeOff).toMatchObject({
      amountMinor: 4000,
      kind: 'settlementDiscount',
      reason: 'Paid early',
    });
    expect(debtStatus(debt, s.debtSettlements.values(), '2026-12-31')).toBe('settled');
    expect(s.transactions.get(added.transactionId)!.amountMinor).toBe(4000);
    expectInvariant(s);
  });

  it('the parts must add up exactly to what is owed; a charge is rebated once', () => {
    const s = apply(start(), buy({ charges: [added] }));
    expect(rejection(s, settle(s, 120000, [{ amountMinor: 6000 }], 0))).toBe(
      'debt:settlementMismatch',
    );
    expect(rejection(s, settle(s, 116000, [{ amountMinor: 7000 }, { amountMinor: 7000 }], 0))).toBe(
      'debt:settlementMismatch',
    );
    expect(rejection(s, settle(s, 125000, [], 0))).toBe('debt:settlementMismatch');
  });
});

describe('write-off history (Q4)', () => {
  const writeOff = (s: LedgerState, reason: string | null) =>
    command(
      'debt.writeOff',
      { debtId: DEBT, reason, ...day(10) },
      { expectedVersion: debtOf(s).version },
    );
  const reopen = (s: LedgerState) =>
    command('debt.reopen', { debtId: DEBT }, { expectedVersion: debtOf(s).version });

  it('keeps every write-off and reopening; only the current one lowers what is owed', () => {
    let s = apply(start(), buy());
    s = apply(s, pay(20000, 0, day(2)));
    s = apply(s, writeOff(s, 'Shop closed'));
    expect(owed(s)).toBe(0);
    expect(debtOf(s).writeOff).toMatchObject({ amountMinor: 100000, reason: 'Shop closed' });
    // The purchase stays an expense in full; no wallet moves.
    expect(expensesReported(s)).toBe(120000);
    expect(cashPaid(s)).toBe(20000);
    expectInvariant(s);
    s = apply(s, reopen(s));
    expect(owed(s)).toBe(100000);
    expect(debtOf(s).pastWriteOffs).toEqual([
      expect.objectContaining({ amountMinor: 100000, reason: 'Shop closed' }),
    ]);
    s = apply(s, pay(40000, 0, day(12)));
    s = apply(s, writeOff(s, null));
    s = apply(s, reopen(s));
    expect(debtOf(s).pastWriteOffs).toHaveLength(2);
    expect(owed(s)).toBe(60000);
    expectInvariant(s);
  });

  it('a plain debt written off is kept at schema version 2, so older apps cannot drop the history', () => {
    let s = apply(
      start(),
      command('debt.open', {
        debtId: DEBT,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Khalid',
        principalMinor: 10000,
        currency: 'SAR',
        cash: null,
        dueDate: null,
        note: null,
        ...WHEN,
      }),
    );
    expect(debtOf(s).schemaVersion).toBe(1);
    s = apply(s, writeOff(s, null));
    expect(debtOf(s).schemaVersion).toBe(2);
    s = apply(s, reopen(s));
    expect(debtOf(s).schemaVersion).toBe(2);
  });
});

/** Small seeded PRNG (as ledgerInvariants.test.ts), so a failure reproduces. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('the ADR-021 invariant under random command sequences (risk 2)', () => {
  it('holds, and nothing is owed below zero, after every accepted or refused command', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = mulberry32(seed);
      const pick = (n: number) => Math.floor(rnd() * n);
      const charges = [charge(5000, true, { kind: 'financing' }), charge(2000, false)];
      let s = apply(start(), buy({ charges, downPayment: downPayment(10000) }));
      for (let step = 0; step < 30; step++) {
        const debt = debtOf(s);
        const active = [...s.debtSettlements.values()].filter(
          (x) => x.debtId === DEBT && x.status === 'posted',
        );
        const candidates: LedgerCommand[] = [
          pay(1 + pick(owed(s) + 2000), pick(2) === 0 ? 0 : 1 + pick(500), day(1 + pick(28))),
          command(
            'financedPurchase.correct',
            {
              transactionId: PHONE,
              correctionId: fresh(),
              amountMinor: 1 + pick(200000),
              expectedRepaidMinor: repaid(s),
              ...day(1 + pick(28)),
            },
            { expectedVersion: purchaseOf(s).version },
          ),
          command(
            'debt.addCharge',
            { debtId: DEBT, charge: charge(1 + pick(3000), pick(2) === 0), ...WHEN },
            { expectedVersion: debt.version },
          ),
          command(
            'debt.rebateCharge',
            {
              debtId: DEBT,
              chargeId: debt.charges![pick(debt.charges!.length)]!.id,
              rebateId: fresh(),
              amountMinor: 1 + pick(3000),
              expectedRepaidMinor: repaid(s),
              ...WHEN,
            },
            { expectedVersion: debt.version },
          ),
          command(
            'debt.writeOff',
            { debtId: DEBT, reason: null, ...WHEN },
            { expectedVersion: debt.version },
          ),
          command('debt.reopen', { debtId: DEBT }, { expectedVersion: debt.version }),
        ];
        if (active.length > 0) {
          const x = active[pick(active.length)]!;
          candidates.push(
            command('debt.voidSettlement', { settlementId: x.id }, { expectedVersion: x.version }),
          );
        }
        const result = applyLedgerCommand(s, candidates[pick(candidates.length)]!, ids);
        if (result.outcome.ok) s = result.state;
        expectInvariant(s);
      }
    }
  });
});
