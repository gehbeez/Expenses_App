// EP-113 (ADR-049): a paid charge on money lent given back. Scenarios R1 to R14 and the P1 and P2
// rules of the plan; every check reads the stored records and ledger entries.
import { describe, expect, it } from 'vitest';
import type { LedgerCommand, Refund, Uuid } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  checkBaselineRecord,
  dashboardSummary,
  emptyLedger,
  incomeReturnLines,
  lentChargePayments,
  lentChargeStates,
  outstandingOf,
  refundCountsInReports,
  refundLines,
  returnablePayments,
  statistics,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import { command, opening, sequentialIds, uuid, wallet } from './ledgerFixtures.ts';

const CASH = uuid(1);
const BANK = uuid(2);
const USD = uuid(3);
const LENT = uuid(0x1200);
const FEES_IN = uuid(0x902);
const OTHER_IN = uuid(0x903);
const START = 1_000_000;
const ISSUED = '2027-03-01T09:00:00.000Z';
const ids = sequentialIds();

/** Commands are issued after every date used here, so no return is in the future. */
const late = <C extends LedgerCommand>(c: C): C => ({ ...c, issuedAt: ISSUED });

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, late(c), ids);
  if (!result.outcome.ok) throw new Error(`${c.type}: ${result.outcome.message}`);
  return result.state;
}

/** A refused command leaves the state as it was. */
function refused(state: LedgerState, c: LedgerCommand): { code: string; message: string } {
  const result = applyLedgerCommand(state, late(c), ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  expect(result.state).toBe(state);
  return { code: result.outcome.code, message: result.outcome.message };
}

/** A day of 2026 or 2027 at 09:00 Riyadh time; month 13 is January 2027. */
const on = (month: number, d: number) => {
  const year = month > 12 ? 2027 : 2026;
  const mm = String(month > 12 ? month - 12 : month).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  return {
    occurredAt: `${year}-${mm}-${dd}T06:00:00.000Z`,
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: `${year}-${mm}-${dd}`,
  };
};

let next = 0x5000;
const fresh = () => uuid(next++);

const start = (): LedgerState =>
  apply(
    apply(
      apply(emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR'), wallet(3, 'USD')]), opening(1, START)),
      opening(2, 0),
    ),
    opening(3, 0),
  );

const lend = (s = start()) =>
  apply(
    s,
    command('debt.open', {
      debtId: LENT,
      direction: 'receivable',
      personId: null,
      counterpartyName: 'Sara',
      principalMinor: 100000,
      currency: 'SAR',
      cash: { walletId: CASH, movementId: fresh() },
      dueDate: null,
      note: null,
      ...on(10, 1),
    }),
  );

const addCharge = (s: LedgerState, amountMinor: number, when = on(10, 2), chargeId = fresh()) =>
  apply(
    s,
    command(
      'debt.addLentCharge',
      { debtId: LENT, chargeId, kind: 'latePayment', amountMinor, note: null, ...when },
      { expectedVersion: s.debts.get(LENT)!.version },
    ),
  );

const receive = (
  s: LedgerState,
  principalMinor: number,
  chargeMinor: number,
  when = on(10, 5),
  categoryId = FEES_IN,
  settlementId = fresh(),
) =>
  apply(
    s,
    command('debt.settle', {
      settlementId,
      debtId: LENT,
      walletId: CASH,
      movementId: principalMinor === 0 ? null : fresh(),
      principalMinor,
      interest: null,
      charge:
        chargeMinor === 0 ? null : { transactionId: fresh(), amountMinor: chargeMinor, categoryId },
      excess: null,
      note: null,
      ...when,
    }),
  );

const chargeIdOf = (s: LedgerState, index = 0) =>
  lentChargeStates(s.debts.get(LENT)!, [...s.debtSettlements.values()])[index]!.charge.id;

/** The return command for these parts, with what each payment paid and returned as read now. */
function giveBack(
  s: LedgerState,
  parts: { paymentId: Uuid; amountMinor: number }[],
  extra: { when?: ReturnType<typeof on>; walletId?: Uuid; chargeId?: Uuid; refundId?: Uuid } = {},
) {
  const chargeId = extra.chargeId ?? chargeIdOf(s);
  const shares = returnablePayments(
    s.debts.get(LENT)!,
    [...s.debtSettlements.values()],
    s.refunds.values(),
  ).filter((r) => r.chargeId === chargeId);
  return command('debt.returnCharge', {
    debtId: LENT,
    chargeId,
    refundId: extra.refundId ?? fresh(),
    walletId: extra.walletId ?? CASH,
    amountMinor: parts.reduce((sum, p) => sum + p.amountMinor, 0),
    parts: parts.map((p) => {
      const share = shares.find((r) => r.paymentId === p.paymentId);
      return {
        ...p,
        expectedPaidMinor: share?.paidMinor ?? 0,
        expectedReturnedMinor: share?.returnedMinor ?? 0,
      };
    }),
    note: null,
    ...(extra.when ?? on(10, 20)),
  });
}

const payments = (s: LedgerState) =>
  [...s.debtSettlements.values()].filter((p) => p.status === 'posted' && p.chargeMinor);
const incomeReturns = (s: LedgerState) =>
  [...s.refunds.values()].filter((r) => r.returnsIncome === true);
const cash = (s: LedgerState, w = CASH) => walletBalance(s.entries, w);
const owed = (s: LedgerState) => outstandingOf(s.debts.get(LENT)!, [...s.debtSettlements.values()]);

/** Category of each payment's charge income, as the application reads it. */
function categories(s: LedgerState): Map<Uuid, Uuid> {
  const map = new Map<Uuid, Uuid>();
  for (const p of s.debtSettlements.values()) {
    const income = p.chargeTransactionId ? s.transactions.get(p.chargeTransactionId) : undefined;
    if (income?.categoryId) map.set(p.id, income.categoryId);
  }
  return map;
}

/** Home's income for one month: gross, returned and net, as `dashboardSummary` gives them. */
function homeIncome(s: LedgerState, month: number) {
  const first = on(month, 1).occurredLocalDate;
  const last = on(month, month === 11 ? 30 : 31).occurredLocalDate;
  const summary = dashboardSummary({
    currency: 'SAR',
    period: { from: first, to: last },
    wallets: [...s.wallets.values()],
    dayTotals: [],
    transactions: [...s.transactions.values()],
    categories: [],
    incomeReturns: incomeReturnLines([...s.refunds.values()], categories(s)),
  });
  return [summary.grossIncomeMinor, summary.incomeReturnsMinor, summary.incomeMinor];
}

/** Paid of each charge never changes with a return: what the borrower paid stays paid. */
const paidOfCharges = (s: LedgerState) =>
  lentChargeStates(s.debts.get(LENT)!, [...s.debtSettlements.values()]).map((k) => k.paidMinor);

/** One debt, one charge of 50.00, paid in full by one payment on 5 October. */
function paidCharge() {
  let s = lend();
  s = addCharge(s, 5000);
  s = receive(s, 10000, 5000);
  return s;
}

describe('EP-113: a return of a paid charge on money lent (R1 to R4)', () => {
  it('R1: a full return in the payment month posts one INCOME_RETURN and lowers net income', () => {
    let s = paidCharge();
    const before = {
      cash: cash(s),
      owed: owed(s),
      entries: s.entries.length,
      debt: s.debts.get(LENT),
    };
    const [payment] = payments(s);
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 5000 }]));
    const added = s.entries.slice(before.entries);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      entryType: 'INCOME_RETURN',
      sourceType: 'refund',
      deltaMinor: -5000,
      walletId: CASH,
      affectsBalance: true,
      inReports: true,
      schemaVersion: 4,
    });
    expect(cash(s)).toBe(before.cash - 5000);
    // What is owed, the charge, the payment and its income never change (ADR-049).
    expect(owed(s)).toBe(before.owed);
    expect(s.debts.get(LENT)).toBe(before.debt);
    expect(paidOfCharges(s)).toEqual([5000]);
    expect(homeIncome(s, 10)).toEqual([5000, 5000, 0]);
    const [refund] = incomeReturns(s);
    expect(refund).toMatchObject({
      returnsIncome: true,
      againstDebtId: LENT,
      originalTransactionId: null,
      categoryId: null,
      schemaVersion: 3,
      parts: [{ paymentId: payment!.id, amountMinor: 5000 }],
    });
  });

  it('R2: a return in a later month leaves the payment month as it was; net may go below zero', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 5000 }], { when: on(11, 3) }));
    expect(homeIncome(s, 10)).toEqual([5000, 0, 5000]);
    expect(homeIncome(s, 11)).toEqual([0, 5000, -5000]);
  });

  it('R3 and R4: partial returns, each in its own month, up to what was paid', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    s = apply(
      s,
      giveBack(s, [{ paymentId: payment!.id, amountMinor: 1000 }], { when: on(10, 20) }),
    );
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 1500 }], { when: on(11, 3) }));
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 2500 }], { when: on(13, 3) }));
    expect(homeIncome(s, 10)).toEqual([5000, 1000, 4000]);
    expect(homeIncome(s, 11)).toEqual([0, 1500, -1500]);
    expect(cash(s)).toBe(START - 100000 + 15000 - 5000);
    // R12: nothing left to return.
    expect(
      refused(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 1 }], { when: on(13, 4) }))
        .message,
    ).toBe('refund:overPaid');
  });
});

describe('EP-113: which payment it returns (P1, R5, R6)', () => {
  it('P1: payments fill charges in payment-date order, whatever order they were entered in', () => {
    let s = lend();
    s = addCharge(s, 3000, on(10, 2));
    s = addCharge(s, 2000, on(10, 3));
    const later = fresh();
    const earlier = fresh();
    s = receive(s, 0, 2500, on(10, 9), FEES_IN, later);
    s = receive(s, 0, 2500, on(10, 6), FEES_IN, earlier);
    const [first, second] = lentChargeStates(s.debts.get(LENT)!, [...s.debtSettlements.values()]);
    expect(
      lentChargePayments(s.debts.get(LENT)!, [...s.debtSettlements.values()]).map((p) => [
        p.chargeId,
        p.paymentId,
        p.paidMinor,
      ]),
    ).toEqual([
      [first!.charge.id, earlier, 2500],
      [first!.charge.id, later, 500],
      [second!.charge.id, later, 2000],
    ]);
  });

  it('R5: a charge paid by two payments; each part counts in its payment’s income category', () => {
    let s = lend();
    s = addCharge(s, 5000);
    s = receive(s, 0, 3000, on(10, 5), FEES_IN);
    s = receive(s, 0, 2000, on(10, 6), OTHER_IN);
    const [a, b] = payments(s);
    s = apply(
      s,
      giveBack(s, [
        { paymentId: a!.id, amountMinor: 1000 },
        { paymentId: b!.id, amountMinor: 2000 },
      ]),
    );
    const lines = incomeReturnLines([...s.refunds.values()], categories(s));
    expect(lines.map((l) => [l.categoryId, l.amountMinor])).toEqual([
      [FEES_IN, 1000],
      [OTHER_IN, 2000],
    ]);
    const stats = statistics({
      currency: 'SAR',
      period: { from: '2026-10-01', to: '2026-10-31' },
      transactions: [...s.transactions.values()],
      categories: [],
      walletIds: [],
      categoryIds: [],
      firstDate: '2026-10-01',
      today: '2026-10-31',
      unit: 'day',
      incomeReturns: lines,
    });
    expect([stats.grossIncomeMinor, stats.incomeReturnsMinor, stats.incomeMinor]).toEqual([
      5000, 3000, 2000,
    ]);
    expect(stats.income.map((c) => [c.categoryId, c.totalMinor])).toEqual([
      [FEES_IN, 2000],
      [OTHER_IN, 0],
    ]);
    // A part never takes more than its own payment paid of the charge.
    expect(refused(s, giveBack(s, [{ paymentId: b!.id, amountMinor: 1 }])).message).toBe(
      'refund:overPaid',
    );
  });

  it('R6: a partly paid charge is returnable up to what was paid; the rest stays owed', () => {
    let s = lend();
    s = addCharge(s, 5000);
    s = receive(s, 0, 2000);
    const owedBefore = owed(s);
    const [payment] = payments(s);
    expect(refused(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 2001 }])).message).toBe(
      'refund:overPaid',
    );
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 2000 }]));
    expect(owed(s)).toBe(owedBefore);
    expect(lentChargeStates(s.debts.get(LENT)!, [...s.debtSettlements.values()])[0]).toMatchObject({
      paidMinor: 2000,
      unpaidMinor: 3000,
    });
  });
});

describe('EP-113: wallets and dates (R7, R8, R13)', () => {
  it('R7: from another wallet in the same currency', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 5000 }], { walletId: BANK }));
    expect(cash(s, BANK)).toBe(-5000);
  });

  it('R8: never from a wallet in another currency', () => {
    const s = paidCharge();
    const [payment] = payments(s);
    expect(
      refused(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 100 }], { walletId: USD }))
        .message,
    ).toBe('refund:currency');
  });

  it('R13: never before the payment it returns, nor in the future', () => {
    const s = paidCharge();
    const [payment] = payments(s);
    expect(
      refused(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 100 }], { when: on(10, 4) }))
        .message,
    ).toBe('refund:beforeOriginal');
    const future = giveBack(s, [{ paymentId: payment!.id, amountMinor: 100 }], {
      when: on(13, 30),
    });
    const result = applyLedgerCommand(s, { ...future, issuedAt: '2027-01-29T09:00:00.000Z' }, ids);
    expect(result.outcome.ok ? 'accepted' : result.outcome.message).toBe('refund:future');
  });
});

describe('EP-113: voids and protection (R9, R10, P2)', () => {
  it('R9: voiding restores every figure; the return stays, voided, and cannot be edited', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    const before = { cash: cash(s), income: homeIncome(s, 10) };
    const id = fresh();
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 5000 }], { refundId: id }));
    for (const edit of [
      command(
        'refund.annotate',
        { refundId: id, categoryId: null, note: 'x' },
        { expectedVersion: 0 },
      ),
      command(
        'refund.revise',
        {
          refundId: id,
          walletId: CASH,
          amountMinor: 100,
          originalTransactionId: null,
          categoryId: null,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
          note: null,
          ...on(10, 20),
        },
        { expectedVersion: 0 },
      ),
    ]) {
      expect(refused(s, edit).message).toBe('refund:incomeReturn');
    }
    s = apply(s, command('refund.void', { refundId: id }, { expectedVersion: 0 }));
    expect(cash(s)).toBe(before.cash);
    expect(homeIncome(s, 10)).toEqual(before.income);
    expect(s.refunds.get(id)).toMatchObject({ status: 'void', returnsIncome: true });
    expect(s.entries.filter((e) => e.sourceId === id).map((e) => e.entryType)).toEqual([
      'INCOME_RETURN',
      'REVERSAL',
    ]);
  });

  it('R10: the payment cannot be cancelled while its return is active', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    const id = fresh();
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 100 }], { refundId: id }));
    const cancel = () =>
      command('debt.voidSettlement', { settlementId: payment!.id }, { expectedVersion: 0 });
    expect(refused(s, cancel()).message).toBe('refund:incomeReturnProtected');
    s = apply(s, command('refund.void', { refundId: id }, { expectedVersion: 0 }));
    s = apply(s, cancel());
    expect(s.debtSettlements.get(payment!.id)?.status).toBe('void');
  });

  it('P2: no other change may leave a return above what its payment paid of the charge', () => {
    let s = lend();
    s = addCharge(s, 3000, on(10, 2));
    s = addCharge(s, 2000, on(10, 3));
    const early = fresh();
    s = receive(s, 0, 3000, on(10, 5), FEES_IN, early);
    s = receive(s, 0, 2000, on(10, 6));
    const late = payments(s).find((p) => p.id !== early)!;
    const second = chargeIdOf(s, 1);
    s = apply(s, giveBack(s, [{ paymentId: late.id, amountMinor: 2000 }], { chargeId: second }));
    // Cancelling the first payment would move the second one onto the first charge.
    expect(
      refused(s, command('debt.voidSettlement', { settlementId: early }, { expectedVersion: 0 }))
        .message,
    ).toBe('refund:incomeReturnProtected');
    // Voiding the debt is refused already while it has payments (EP-016).
    expect(
      refused(
        s,
        command('debt.void', { debtId: LENT }, { expectedVersion: s.debts.get(LENT)!.version }),
      ).message,
    ).toBe('debt:hasSettlements');
  });
});

describe('EP-113: after the debt closes, limits and retries (R11, R12, R14)', () => {
  it('R11: returnable after the debt is settled, written off or partly forgiven', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    s = apply(
      s,
      command(
        'debt.forgive',
        {
          debtId: LENT,
          forgivenessId: fresh(),
          amountMinor: 1000,
          reason: null,
          expectedOwedMinor: owed(s),
          ...on(10, 10),
        },
        { expectedVersion: s.debts.get(LENT)!.version },
      ),
    );
    s = apply(
      s,
      command(
        'debt.writeOff',
        { debtId: LENT, reason: null, ...on(10, 11) },
        { expectedVersion: s.debts.get(LENT)!.version },
      ),
    );
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 5000 }]));
    expect(incomeReturns(s)).toHaveLength(1);
  });

  it('R12: the paid part stays returnable when the unpaid part was waived', () => {
    let s = lend();
    s = addCharge(s, 5000);
    s = receive(s, 0, 2000);
    s = apply(
      s,
      command(
        'debt.waiveLentCharge',
        {
          debtId: LENT,
          chargeId: chargeIdOf(s),
          waiveId: fresh(),
          amountMinor: 3000,
          expectedOwedMinor: owed(s),
          ...on(10, 8),
        },
        { expectedVersion: s.debts.get(LENT)!.version },
      ),
    );
    const [payment] = payments(s);
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 2000 }]));
    expect(incomeReturns(s)).toHaveLength(1);
  });

  it('R12: an amount never received is refused', () => {
    let s = lend();
    s = addCharge(s, 5000);
    s = receive(s, 10000, 0);
    const [principalOnly] = [...s.debtSettlements.values()];
    expect(
      refused(s, giveBack(s, [{ paymentId: principalOnly!.id, amountMinor: 100 }])).message,
    ).toBe('refund:overPaid');
  });

  it('R14: a retry replays; a stale view from another device is a conflict for review', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    const first = giveBack(s, [{ paymentId: payment!.id, amountMinor: 3000 }]);
    // The second device read the same state before the first return reached it.
    const second = giveBack(s, [{ paymentId: payment!.id, amountMinor: 3000 }]);
    s = apply(s, first);
    const replay = applyLedgerCommand(s, late(first), ids);
    expect(replay.replayed).toBe(true);
    expect(replay.state).toBe(s);
    expect(refused(s, second).code).toBe('VERSION_CONFLICT');
    expect(incomeReturns(s)).toHaveLength(1);
    expect(cash(s)).toBe(START - 100000 + 15000 - 3000);
  });
});

describe('EP-113: kept apart from expense refunds (ADR-049)', () => {
  it('never counts as an expense refund, and expenses and budgets never change', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 5000 }]));
    const [refund] = incomeReturns(s) as [Refund];
    expect(refundCountsInReports(refund, { includeBalanceExcluded: true })).toBe(false);
    expect(refundLines([refund], s.transactions)).toEqual([]);
    const summary = dashboardSummary({
      currency: 'SAR',
      period: { from: '2026-10-01', to: '2026-10-31' },
      wallets: [...s.wallets.values()],
      dayTotals: [],
      transactions: [...s.transactions.values()],
      categories: [],
      refunds: refundLines([...s.refunds.values()], s.transactions),
      incomeReturns: incomeReturnLines([...s.refunds.values()], categories(s)),
    });
    expect([summary.grossExpenseMinor, summary.refundsMinor, summary.expenseMinor]).toEqual([
      0, 0, 0,
    ]);
  });

  it('an uploaded return is checked against its one entry (EP-021 D2)', () => {
    let s = paidCharge();
    const [payment] = payments(s);
    s = apply(s, giveBack(s, [{ paymentId: payment!.id, amountMinor: 5000 }]));
    const [refund] = incomeReturns(s) as [Refund];
    const own = s.entries.filter((e) => e.sourceId === refund.id);
    const context = { wallets: s.wallets, transactions: new Map(), debts: s.debts };
    expect(checkBaselineRecord({ table: 'refunds', record: refund }, own, context)).toBeNull();
    const wrong = own.map((e) => ({ ...e, deltaMinor: 5000 }));
    expect(checkBaselineRecord({ table: 'refunds', record: refund }, wrong, context)).toMatch(
      /do not match/,
    );
    expect(
      checkBaselineRecord({ table: 'refunds', record: refund }, own, {
        ...context,
        debts: new Map(),
      }),
    ).toMatch(/debt is missing/);
  });
});
