// Batch 10 PR A (ADR-048): refunds of a financed purchase (EP-104), partial forgiveness and
// charges on money lent (EP-105). Every check reads the stored records and ledger entries.
import { describe, expect, it } from 'vitest';
import type { Debt, LedgerCommand, Refund } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  checkBaselineRecord,
  countsInReports,
  debtStatus,
  emptyLedger,
  financingBreakdownOf,
  lentChargeStates,
  lentChargesUnpaidOf,
  outstandingOf,
  owedTimeline,
  principalOwedOf,
  refundCountsInReports,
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
const INCOME = uuid(0x902);
const START = 1_000_000;
const ids = sequentialIds();
const OFF: ReportingOptions = { includeBalanceExcluded: false };

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(`${c.type}: ${result.outcome.message}`);
  return result.state;
}

/** A refused command leaves the state as it was: nothing partial is written. */
function rejection(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  expect(result.state).toBe(state);
  return result.outcome.message;
}

function rejectionCode(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  expect(result.state).toBe(state);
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

let next = 0x3000;
const fresh = () => uuid(next++);

type Payload<T extends LedgerCommand['type']> = Extract<LedgerCommand, { type: T }>['payload'];

const buy = (extra: Partial<Payload<'financedPurchase.create'>> = {}) =>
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
  when = WHEN,
  extra: Partial<Payload<'debt.settle'>> = {},
  debtId = DEBT,
) =>
  command('debt.settle', {
    settlementId: fresh(),
    debtId,
    walletId: CASH,
    movementId: fresh(),
    principalMinor,
    interest: null,
    excess: null,
    note: null,
    ...when,
    ...extra,
  });

const debtOf = (s: LedgerState, id = DEBT): Debt => s.debts.get(id)!;
const settlementsOf = (s: LedgerState) => [...s.debtSettlements.values()];
const owed = (s: LedgerState, id = DEBT) => outstandingOf(debtOf(s, id), settlementsOf(s));
const refundedOf = (s: LedgerState, original = PHONE) =>
  [...s.refunds.values()]
    .filter((r) => r.originalTransactionId === original && r.status === 'posted')
    .reduce((sum, r) => sum + r.appliedAmountMinor, 0);
const cash = (s: LedgerState, w = CASH) => walletBalance(s.entries, w);

/** Return of the phone, with what was owed and refunded as this device sees them. */
const giveBack = (
  s: LedgerState,
  parts: { wallet?: number; debt?: number; walletId?: string; applied?: number | null },
  when = WHEN,
  extra: Partial<Payload<'financedPurchase.return'>> = {},
) =>
  command(
    'financedPurchase.return',
    {
      returnId: fresh(),
      transactionId: PHONE,
      wallet:
        parts.wallet === undefined
          ? null
          : {
              refundId: fresh(),
              walletId: parts.walletId ?? CASH,
              amountMinor: parts.wallet,
              appliedAmountMinor: parts.applied ?? null,
              rate: null,
              rateDate: null,
            },
      debt: parts.debt === undefined ? null : { refundId: fresh(), amountMinor: parts.debt },
      note: 'Returned',
      expectedOwedMinor: owed(s),
      expectedRefundedMinor: refundedOf(s),
      ...when,
      ...extra,
    },
    { expectedVersion: debtOf(s).version },
  );

/** Net expenses as reports count them, balance-excluded entries left out (ADR-021, ADR-025). */
function netExpenses(s: LedgerState, options = OFF): number {
  let total = 0;
  for (const t of s.transactions.values()) {
    if (t.kind === 'expense' && countsInReports(t, options)) total += t.amountMinor;
  }
  for (const r of s.refunds.values()) {
    if (refundCountsInReports(r, options)) total -= r.appliedAmountMinor;
  }
  return total;
}

function income(s: LedgerState): number {
  let total = 0;
  for (const t of s.transactions.values()) {
    if (t.kind === 'income' && countsInReports(t, OFF)) total += t.amountMinor;
  }
  return total;
}

/** Cash out of both SAR wallets since the start, net of cash refunded (ADR-048 invariant). */
const cashNet = (s: LedgerState) => START - cash(s, CASH) - cash(s, CARD);

const forgivenOf = (d: Debt) =>
  (d.forgiveness ?? [])
    .filter((f) => f.cancelledAt === null)
    .reduce((a, f) => a + f.amountMinor, 0);

/**
 * ADR-048's extension of the ADR-021 invariant: expenses recognized (price, charges and interest
 * paid, minus refunds) = cash paid net of cash refunded + what is owed + written off + forgiven.
 * What is owed is never below zero at any point of the debt's timeline.
 */
function expectInvariant(s: LedgerState): void {
  const debt = debtOf(s);
  if (debt.status === 'void') {
    expect(netExpenses(s)).toBe(0);
    expect(cashNet(s)).toBe(0);
    return;
  }
  expect(netExpenses(s)).toBe(
    cashNet(s) + owed(s) + (debt.writeOff?.amountMinor ?? 0) + forgivenOf(debt),
  );
  for (const point of owedTimeline(debt, settlementsOf(s))) {
    expect(point.owedMinor).toBeGreaterThanOrEqual(0);
  }
  const b = financingBreakdownOf(debt, settlementsOf(s));
  expect(b.owedMinor).toBe(
    b.originalObligationMinor +
      b.correctionsMinor -
      b.rebatesMinor -
      b.refundsOffDebtMinor -
      b.forgivenMinor -
      b.repaymentsMinor -
      b.writtenOffMinor,
  );
}

describe('EP-104: the plan example, a 1,200 phone with 200 down returned in full', () => {
  it('1,000 off what is owed and 200 to a wallet: expenses 0, cash 0, owed 0', () => {
    let s = apply(start(), buy({ downPayment: downPayment(20000) }));
    expect(owed(s)).toBe(100000);
    const before = s.entries.length;
    s = apply(s, giveBack(s, { wallet: 20000, debt: 100000 }, day(5)));
    expect(netExpenses(s)).toBe(0);
    expect(cashNet(s)).toBe(0);
    expect(owed(s)).toBe(0);
    expect(debtStatus(debtOf(s), settlementsOf(s), '2026-12-31')).toBe('settled');
    expectInvariant(s);
    // Two refunds, one REFUND entry each: cash in the wallet, the debt part with no balance effect.
    const added = s.entries.slice(before);
    expect(added.map((e) => [e.entryType, e.deltaMinor, e.affectsBalance, e.inReports])).toEqual([
      ['REFUND', 20000, true, true],
      ['REFUND', 100000, false, true],
    ]);
    const refunds = [...s.refunds.values()];
    const toWallet = refunds.find((r) => r.againstDebtId === undefined)!;
    const offDebt = refunds.find((r) => r.againstDebtId === DEBT)!;
    expect(toWallet).toMatchObject({
      originalTransactionId: PHONE,
      walletId: CASH,
      amountMinor: 20000,
      affectsBalance: true,
      inReports: true,
      schemaVersion: 2,
      occurredLocalDate: '2026-12-05',
    });
    expect(offDebt).toMatchObject({
      originalTransactionId: PHONE,
      walletId: CASH,
      amountMinor: 20000 * 5,
      affectsBalance: false,
      inReports: true,
      schemaVersion: 2,
    });
    expect(toWallet.returnGroupId).toBe(offDebt.returnGroupId);
    expect(debtOf(s).refunds).toEqual([
      { refundId: offDebt.id, amountMinor: 100000, ...day(5), status: 'posted' },
    ]);
    expect(debtOf(s).schemaVersion).toBe(3);
    // The purchase itself never changes (ADR-025).
    expect(s.transactions.get(PHONE)).toMatchObject({ amountMinor: 120000, version: 0 });
  });

  it('counts in the refund month even with balance-excluded entries left out of reports', () => {
    let s = apply(start(), buy());
    s = apply(s, giveBack(s, { debt: 30000 }, day(5)));
    const offDebt = [...s.refunds.values()][0]!;
    expect(refundCountsInReports(offDebt, OFF)).toBe(true);
    expect(netExpenses(s, OFF)).toBe(90000);
    expect(netExpenses(s, { includeBalanceExcluded: true })).toBe(90000);
  });
});

describe('EP-104: refunds to a wallet, off what is owed, and both', () => {
  it('a wallet refund adds cash and leaves what is owed', () => {
    let s = apply(start(), buy());
    s = apply(s, giveBack(s, { wallet: 15000 }, day(3)));
    expect(cash(s)).toBe(START + 15000);
    expect(owed(s)).toBe(120000);
    expect(netExpenses(s)).toBe(105000);
    expectInvariant(s);
  });

  it('a refund off what is owed moves no cash and lowers what is owed from its date', () => {
    let s = apply(start(), buy());
    s = apply(s, giveBack(s, { debt: 40000 }, day(3)));
    expect(cash(s)).toBe(START);
    expect(owed(s)).toBe(80000);
    expect(netExpenses(s)).toBe(80000);
    expectInvariant(s);
  });

  it('several partial refunds, then payments, keep the invariant at every step', () => {
    let s = apply(start(), buy({ downPayment: downPayment(20000) }));
    s = apply(s, giveBack(s, { debt: 10000 }, day(2)));
    expectInvariant(s);
    s = apply(s, pay(30000, day(3)));
    expectInvariant(s);
    s = apply(s, giveBack(s, { wallet: 5000, debt: 5000 }, day(4)));
    expectInvariant(s);
    expect(refundedOf(s)).toBe(20000);
    expect(owed(s)).toBe(55000);
    s = apply(s, pay(55000, day(6)));
    expect(owed(s)).toBe(0);
    // Settled: only a wallet refund remains possible.
    expect(rejection(s, giveBack(s, { debt: 1 }, day(7)))).toBe('debt:refundOverOwed');
    s = apply(s, giveBack(s, { wallet: 100000 }, day(7)));
    expect(refundedOf(s)).toBe(120000);
    expect(netExpenses(s)).toBe(0);
    expectInvariant(s);
  });

  it('refuses more than the price in total, and writes nothing', () => {
    let s = apply(start(), buy());
    s = apply(s, giveBack(s, { wallet: 100000 }, day(2)));
    expect(rejection(s, giveBack(s, { wallet: 20001 }, day(3)))).toBe('refund:overCap');
    expect(rejection(s, giveBack(s, { wallet: 10000, debt: 10001 }, day(3)))).toBe(
      'refund:overCap',
    );
  });

  it('refuses a debt part above what is owed; the rest can only go to a wallet', () => {
    let s = apply(start(), buy({ downPayment: downPayment(100000) }));
    expect(owed(s)).toBe(20000);
    expect(rejection(s, giveBack(s, { debt: 20001 }, day(2)))).toBe('debt:refundOverOwed');
    // Atomic: a valid wallet part is not written when the debt part is refused.
    expect(rejection(s, giveBack(s, { wallet: 5000, debt: 30000 }, day(2)))).toBe(
      'debt:refundOverOwed',
    );
    s = apply(s, giveBack(s, { wallet: 30000, debt: 20000 }, day(2)));
    expect(owed(s)).toBe(0);
    expect(s.debts.size).toBe(1);
    expectInvariant(s);
  });

  it('refuses a backdated debt part that would take what is owed below zero later', () => {
    // 1,000 owed; 800 paid on the 10th (200 left); a 500 charge added on the 20th (700 now).
    let s = apply(start(), buy({ amountMinor: 100000 }));
    s = apply(s, pay(80000, day(10)));
    s = apply(
      s,
      command(
        'debt.addCharge',
        {
          debtId: DEBT,
          charge: {
            chargeId: fresh(),
            transactionId: fresh(),
            kind: 'latePayment',
            amountMinor: 50000,
            addedToDebt: true,
            walletId: CASH,
            categoryId: FEES,
            note: null,
          },
          ...day(20),
        },
        { expectedVersion: debtOf(s).version },
      ),
    );
    expect(owed(s)).toBe(70000);
    // 300 off on the 15th: 700 is owed today, but on the 15th only 200 was.
    expect(rejection(s, giveBack(s, { debt: 30000 }, day(15)))).toBe('debt:refundOverOwed');
    s = apply(s, giveBack(s, { debt: 20000 }, day(15)));
    s = apply(s, giveBack(s, { debt: 30000 }, day(21)));
    expect(owed(s)).toBe(20000);
    expectInvariant(s);
  });

  it('is not dated before the purchase, and needs the purchase’s own currency off the debt', () => {
    const s = apply(start(), buy({ ...day(10) }));
    expect(rejection(s, giveBack(s, { debt: 100 }, day(9)))).toBe('refund:beforeOriginal');
    // A wallet in another currency needs the applied amount (ADR-025).
    expect(rejection(s, giveBack(s, { wallet: 100, walletId: USD }, day(11)))).toBe(
      'refund:amountOrRateNeeded',
    );
    const t = apply(s, giveBack(s, { wallet: 100, walletId: USD, applied: 375 }, day(11)));
    expect(refundedOf(t)).toBe(375);
    expect(cash(t, USD)).toBe(100);
  });

  it('carries what was owed and refunded; a change from another device is a conflict', () => {
    let s = apply(start(), buy());
    const stale = giveBack(s, { debt: 1000 }, day(2));
    s = apply(s, pay(5000, day(1)));
    expect(rejectionCode(s, { ...stale, expectedVersion: debtOf(s).version })).toBe(
      'VERSION_CONFLICT',
    );
    const staleRefunds = giveBack(s, { wallet: 1000 }, day(2));
    s = apply(s, giveBack(s, { wallet: 1000 }, day(2)));
    expect(rejectionCode(s, staleRefunds)).toBe('VERSION_CONFLICT');
  });

  it('a retry replays; the same key with other content is refused', () => {
    let s = apply(start(), buy());
    const c = giveBack(s, { wallet: 1000, debt: 2000 }, day(2));
    s = apply(s, c);
    const again = applyLedgerCommand(s, c, ids);
    expect(again.replayed).toBe(true);
    expect(again.state.entries).toHaveLength(s.entries.length);
    expect(again.state.refunds.size).toBe(2);
    const changed = { ...c, payload: { ...c.payload, note: 'other' } };
    expect(applyLedgerCommand(s, changed, ids).outcome).toMatchObject({
      ok: false,
      code: 'IDEMPOTENCY_REPLAY',
    });
  });

  it('is refused on a written-off debt, and plain refunds still cannot reach the purchase', () => {
    let s = apply(start(), buy());
    expect(
      rejection(
        s,
        command('refund.record', {
          refundId: fresh(),
          walletId: CASH,
          amountMinor: 100,
          originalTransactionId: PHONE,
          categoryId: null,
          appliedAmountMinor: null,
          rate: null,
          rateDate: null,
          note: null,
          ...day(2),
        }),
      ),
    ).toBe('refund:financed');
    s = apply(
      s,
      command(
        'debt.writeOff',
        { debtId: DEBT, reason: null, ...day(3) },
        { expectedVersion: debtOf(s).version },
      ),
    );
    expect(rejection(s, giveBack(s, { debt: 100 }, day(4)))).toBe('debt:writtenOff');
    // Cash back is still possible: nothing on the debt changes.
    s = apply(s, giveBack(s, { wallet: 100 }, day(4)));
    expectInvariant(s);
  });
});

describe('EP-104: protection of the purchase and voiding each part', () => {
  it('blocks voiding the purchase and a correction below the refunded total', () => {
    let s = apply(start(), buy());
    s = apply(s, giveBack(s, { wallet: 30000 }, day(2)));
    expect(
      rejection(
        s,
        command(
          'transaction.void',
          { transactionId: PHONE },
          { expectedVersion: s.transactions.get(PHONE)!.version },
        ),
      ),
    ).toBe('refund:originalProtected');
    const correct = (amountMinor: number) =>
      command(
        'financedPurchase.correct',
        {
          transactionId: PHONE,
          correctionId: fresh(),
          amountMinor,
          expectedRepaidMinor: settledOf(debtOf(s), settlementsOf(s)),
          ...day(3),
        },
        { expectedVersion: s.transactions.get(PHONE)!.version },
      );
    expect(rejection(s, correct(29999))).toBe('refund:originalProtected');
    s = apply(s, correct(30000));
    expectInvariant(s);
  });

  it('a correction never takes what is owed below zero once a debt part exists', () => {
    let s = apply(start(), buy());
    s = apply(s, giveBack(s, { debt: 60000 }, day(2)));
    s = apply(s, pay(50000, day(3)));
    expect(owed(s)).toBe(10000);
    const correct = (amountMinor: number) =>
      command(
        'financedPurchase.correct',
        {
          transactionId: PHONE,
          correctionId: fresh(),
          amountMinor,
          expectedRepaidMinor: 50000,
          ...day(4),
        },
        { expectedVersion: s.transactions.get(PHONE)!.version },
      );
    expect(rejection(s, correct(109999))).toBe('debt:belowSettled');
    s = apply(s, correct(110000));
    expect(owed(s)).toBe(0);
    expectInvariant(s);
  });

  it('voiding the debt part owes it again; voiding the wallet part takes the cash back', () => {
    let s = apply(start(), buy());
    s = apply(s, giveBack(s, { wallet: 10000, debt: 20000 }, day(2)));
    const [toWallet, offDebt] = [...s.refunds.values()] as [Refund, Refund];
    const version = debtOf(s).version;
    s = apply(
      s,
      command('refund.void', { refundId: offDebt.id }, { expectedVersion: offDebt.version }),
    );
    expect(owed(s)).toBe(120000);
    expect(debtOf(s).version).toBe(version + 1);
    expect(debtOf(s).refunds![0]!.status).toBe('void');
    expect(s.refunds.get(offDebt.id)!.status).toBe('void');
    expectInvariant(s);
    s = apply(
      s,
      command('refund.void', { refundId: toWallet.id }, { expectedVersion: toWallet.version }),
    );
    expect(cash(s)).toBe(START);
    expect(netExpenses(s)).toBe(120000);
    expectInvariant(s);
    // A financed refund is changed by voiding and recording again, never revised.
    expect(
      rejection(
        s,
        command(
          'refund.revise',
          {
            refundId: toWallet.id,
            walletId: CASH,
            amountMinor: 1,
            originalTransactionId: PHONE,
            categoryId: null,
            appliedAmountMinor: null,
            rate: null,
            rateDate: null,
            note: null,
            ...day(2),
          },
          { expectedVersion: 1 },
        ),
      ),
    ).toContain('void');
  });
});

describe('ADR-048 (D4): interest and charges paid now are refunded to a wallet', () => {
  const refundOf = (originalTransactionId: string, amountMinor: number) =>
    command('refund.record', {
      refundId: fresh(),
      walletId: CASH,
      amountMinor,
      originalTransactionId,
      categoryId: null,
      appliedAmountMinor: null,
      rate: null,
      rateDate: null,
      note: null,
      ...day(5),
    });

  it('a payment whose interest has an active refund cannot be cancelled (defect on main)', () => {
    let s = apply(start(), buy());
    const interestId = fresh();
    const payment = pay(10000, day(2), {
      interest: { transactionId: interestId, amountMinor: 1000, categoryId: FEES },
    });
    s = apply(s, payment);
    expect(rejection(s, refundOf(interestId, 1001))).toBe('refund:overCap');
    s = apply(s, refundOf(interestId, 1000));
    expectInvariant(s);
    const voidPayment = command(
      'debt.voidSettlement',
      { settlementId: payment.payload.settlementId },
      { expectedVersion: 0 },
    );
    // Before ADR-048 this voided the interest and left its refund active.
    expect(rejection(s, voidPayment)).toBe('refund:originalProtected');
    const refund = [...s.refunds.values()].find((r) => r.originalTransactionId === interestId)!;
    s = apply(s, command('refund.void', { refundId: refund.id }, { expectedVersion: 0 }));
    s = apply(s, voidPayment);
    expect(s.transactions.get(interestId)!.status).toBe('void');
    expectInvariant(s);
  });

  it('a charge paid now is refunded within its amount and then cannot be cancelled', () => {
    const chargeId = fresh();
    const expenseId = fresh();
    let s = apply(
      start(),
      buy({
        charges: [
          {
            chargeId,
            transactionId: expenseId,
            kind: 'administrative',
            amountMinor: 3000,
            addedToDebt: false,
            walletId: CASH,
            categoryId: FEES,
            note: null,
          },
        ],
      }),
    );
    expect(rejection(s, refundOf(expenseId, 3001))).toBe('refund:overCap');
    s = apply(s, refundOf(expenseId, 1000));
    expectInvariant(s);
    expect(
      rejection(
        s,
        command(
          'debt.voidCharge',
          { debtId: DEBT, chargeId },
          { expectedVersion: debtOf(s).version },
        ),
      ),
    ).toBe('refund:originalProtected');
  });
});

describe('EP-105: partial forgiveness (D5, A2)', () => {
  const RECEIVABLE = uuid(0x1100);
  const lend = (principalMinor = 100000) =>
    command('debt.open', {
      debtId: RECEIVABLE,
      direction: 'receivable',
      personId: null,
      counterpartyName: 'Khalid',
      principalMinor,
      currency: 'SAR',
      cash: { walletId: CASH, movementId: fresh() },
      dueDate: null,
      note: null,
      ...WHEN,
    });
  const forgive = (s: LedgerState, amountMinor: number, when = WHEN, id = RECEIVABLE) =>
    command(
      'debt.forgive',
      {
        debtId: id,
        forgivenessId: fresh(),
        amountMinor,
        reason: 'Hardship',
        expectedOwedMinor: owed(s, id),
        ...when,
      },
      { expectedVersion: debtOf(s, id).version },
    );

  it('on money lent: lowers what is owed, posts nothing, never income or expense', () => {
    let s = apply(start(), lend());
    const entries = s.entries.length;
    s = apply(s, forgive(s, 30000, day(2)));
    expect(owed(s, RECEIVABLE)).toBe(70000);
    expect(s.entries).toHaveLength(entries);
    expect(income(s)).toBe(0);
    expect(netExpenses(s)).toBe(0);
    const debt = debtOf(s, RECEIVABLE);
    expect(debt.schemaVersion).toBe(3);
    expect(debt.forgiveness).toEqual([
      {
        id: debt.forgiveness![0]!.id,
        amountMinor: 30000,
        ...day(2),
        reason: 'Hardship',
        recordedAt: '2026-11-02T09:00:00.000Z',
        cancelledAt: null,
      },
    ]);
    expect(debtStatus(debt, settlementsOf(s), '2026-12-31')).toBe('open');
  });

  it('cancel keeps the forgiveness in the history and owes it again', () => {
    let s = apply(start(), lend());
    s = apply(s, forgive(s, 30000, day(2)));
    const id = debtOf(s, RECEIVABLE).forgiveness![0]!.id;
    const cancel = () =>
      command(
        'debt.cancelForgiveness',
        { debtId: RECEIVABLE, forgivenessId: id },
        { expectedVersion: debtOf(s, RECEIVABLE).version },
      );
    s = apply(s, cancel());
    expect(owed(s, RECEIVABLE)).toBe(100000);
    expect(debtOf(s, RECEIVABLE).forgiveness![0]!.cancelledAt).toBe('2026-11-02T09:00:00.000Z');
    expect(rejection(s, cancel())).toBe('debt:forgivenessCancelled');
  });

  it('on a payable: what is owed falls; the expense recognized stays (invariant)', () => {
    let s = apply(start(), buy({ downPayment: downPayment(20000) }));
    s = apply(s, forgive(s, 25000, day(3), DEBT));
    expect(owed(s)).toBe(75000);
    expect(netExpenses(s)).toBe(120000);
    expectInvariant(s);
    // A write-off takes only what is left; reopening restores only the write-off.
    s = apply(
      s,
      command(
        'debt.writeOff',
        { debtId: DEBT, reason: null, ...day(4) },
        { expectedVersion: debtOf(s).version },
      ),
    );
    expect(debtOf(s).writeOff!.amountMinor).toBe(75000);
    expectInvariant(s);
    s = apply(s, command('debt.reopen', { debtId: DEBT }, { expectedVersion: debtOf(s).version }));
    expect(owed(s)).toBe(75000);
    expectInvariant(s);
  });

  it('never above what is owed on its date or later, nor before the debt, nor on nothing', () => {
    let s = apply(start(), lend());
    s = apply(s, pay(90000, day(10), {}, RECEIVABLE));
    expect(rejection(s, forgive(s, 10001, day(5)))).toBe('debt:forgiveTooLarge');
    expect(rejection(s, forgive(s, 100, { ...WHEN, occurredLocalDate: '2026-10-31' }))).toBe(
      'debt:beforeDebt',
    );
    s = apply(s, forgive(s, 10000, day(5)));
    expect(owed(s, RECEIVABLE)).toBe(0);
    for (const p of owedTimeline(debtOf(s, RECEIVABLE), settlementsOf(s))) {
      expect(p.owedMinor).toBeGreaterThanOrEqual(0);
    }
    expect(rejection(s, forgive(s, 1, day(11)))).toBe('debt:nothingOwed');
  });

  it('a stale amount owed is a conflict', () => {
    let s = apply(start(), lend());
    const stale = forgive(s, 1000, day(2));
    s = apply(s, pay(1000, day(1), {}, RECEIVABLE));
    expect(rejectionCode(s, stale)).toBe('VERSION_CONFLICT');
  });
});

describe('EP-105: charges on money lent (D6, A1, A2)', () => {
  const LENT = uuid(0x1200);
  const lend = () =>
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
      ...WHEN,
    });
  const addCharge = (s: LedgerState, amountMinor: number, when = WHEN, chargeId = fresh()) =>
    command(
      'debt.addLentCharge',
      { debtId: LENT, chargeId, kind: 'latePayment', amountMinor, note: null, ...when },
      { expectedVersion: debtOf(s, LENT).version },
    );
  const receive = (principalMinor: number, chargeMinor: number, when = WHEN, interest = 0) => {
    const transactionId = fresh();
    return command('debt.settle', {
      settlementId: fresh(),
      debtId: LENT,
      walletId: CASH,
      movementId: principalMinor === 0 ? null : fresh(),
      principalMinor,
      interest:
        interest === 0
          ? null
          : { transactionId: fresh(), amountMinor: interest, categoryId: INCOME },
      charge:
        chargeMinor === 0 ? null : { transactionId, amountMinor: chargeMinor, categoryId: INCOME },
      excess: null,
      note: null,
      ...when,
    });
  };
  const states = (s: LedgerState) =>
    lentChargeStates(debtOf(s, LENT), settlementsOf(s)).map((k) => [
      k.amountMinor,
      k.paidMinor,
      k.unpaidMinor,
    ]);

  it('adding a charge raises what is owed with no income and no entry', () => {
    let s = apply(start(), lend());
    const entries = s.entries.length;
    s = apply(s, addCharge(s, 5000, day(1)));
    expect(owed(s, LENT)).toBe(105000);
    expect(principalOwedOf(debtOf(s, LENT), settlementsOf(s))).toBe(100000);
    expect(s.entries).toHaveLength(entries);
    expect(income(s)).toBe(0);
    expect(debtOf(s, LENT).schemaVersion).toBe(3);
  });

  it('is refused on money the user owes (EP-038 charges stay for those)', () => {
    const s = apply(start(), buy());
    expect(
      rejection(
        s,
        command(
          'debt.addLentCharge',
          {
            debtId: DEBT,
            chargeId: fresh(),
            kind: 'latePayment',
            amountMinor: 1,
            note: null,
            ...WHEN,
          },
          { expectedVersion: debtOf(s).version },
        ),
      ),
    ).toBe('debt:lentChargePayable');
  });

  it('the charge part of a payment is income once, filling charges oldest first', () => {
    let s = apply(start(), lend());
    s = apply(s, addCharge(s, 3000, day(1)));
    s = apply(s, addCharge(s, 2000, day(2)));
    const cashBefore = cash(s);
    const payment = receive(10000, 4000, day(3));
    s = apply(s, payment);
    expect(cash(s)).toBe(cashBefore + 14000);
    expect(income(s)).toBe(4000);
    expect(states(s)).toEqual([
      [3000, 3000, 0],
      [2000, 1000, 1000],
    ]);
    expect(owed(s, LENT)).toBe(91000);
    const settlement = s.debtSettlements.get(payment.payload.settlementId)!;
    expect(settlement).toMatchObject({
      principalMinor: 10000,
      chargeMinor: 4000,
      schemaVersion: 2,
    });
    const incomeTx = s.transactions.get(settlement.chargeTransactionId!)!;
    expect(incomeTx).toMatchObject({ kind: 'income', amountMinor: 4000, categoryId: INCOME });
    expect(incomeTx.settlementId).toBe(settlement.id);
    // A retry posts the income once.
    expect(applyLedgerCommand(s, payment, ids).replayed).toBe(true);
    expect(income(s)).toBe(4000);
  });

  it('principal is never income; neither part may exceed what it pays', () => {
    let s = apply(start(), lend());
    s = apply(s, addCharge(s, 3000, day(1)));
    expect(rejection(s, receive(1, 3001, day(2)))).toBe('debt:chargeOverpayment');
    // A charge cannot be paid as principal.
    expect(rejection(s, receive(100001, 0, day(2)))).toBe('debt:overpayment');
    s = apply(s, receive(100000, 0, day(2)));
    expect(income(s)).toBe(0);
    expect(owed(s, LENT)).toBe(3000);
    // With the principal repaid, a payment of the charge alone has no movement (owner, A1).
    const movements = s.movements.size;
    const fee = receive(0, 3000, day(3));
    s = apply(s, fee);
    expect(s.movements.size).toBe(movements);
    expect(s.debtSettlements.get(fee.payload.settlementId)).toMatchObject({
      principalMinor: 0,
      movementId: null,
      chargeMinor: 3000,
    });
    expect(income(s)).toBe(3000);
    expect(owed(s, LENT)).toBe(0);
    expect(debtStatus(debtOf(s, LENT), settlementsOf(s), '2026-12-31')).toBe('settled');
    // Cancelling it reverses the income; nothing else moves.
    s = apply(
      s,
      command(
        'debt.voidSettlement',
        { settlementId: fee.payload.settlementId },
        { expectedVersion: 0 },
      ),
    );
    expect(income(s)).toBe(0);
    expect(owed(s, LENT)).toBe(3000);
  });

  it('a payment of nothing, or principal 0 with a movement, is refused', () => {
    let s = apply(start(), lend());
    s = apply(s, addCharge(s, 3000, day(1)));
    const bare = receive(0, 3000, day(2));
    const withMovement = { ...bare, payload: { ...bare.payload, movementId: fresh() } };
    expect(rejection(s, withMovement)).toBe('debt:principalOrCharges');
  });

  it('voiding a payment reverses its movement, interest and charge income together', () => {
    let s = apply(start(), lend());
    s = apply(s, addCharge(s, 3000, day(1)));
    const cashBefore = cash(s);
    const payment = receive(20000, 3000, day(2), 500);
    s = apply(s, payment);
    expect(income(s)).toBe(3500);
    s = apply(
      s,
      command(
        'debt.voidSettlement',
        { settlementId: payment.payload.settlementId },
        { expectedVersion: 0 },
      ),
    );
    expect(income(s)).toBe(0);
    expect(cash(s)).toBe(cashBefore);
    expect(owed(s, LENT)).toBe(103000);
    expect(states(s)).toEqual([[3000, 0, 3000]]);
  });

  it('waive (A2) lowers what is owed with no income, never above what is unpaid', () => {
    let s = apply(start(), lend());
    const chargeId = fresh();
    s = apply(s, addCharge(s, 3000, day(1), chargeId));
    s = apply(s, receive(1000, 1000, day(2)));
    const waive = (amountMinor: number) =>
      command(
        'debt.waiveLentCharge',
        {
          debtId: LENT,
          chargeId,
          waiveId: fresh(),
          amountMinor,
          expectedOwedMinor: owed(s, LENT),
          ...day(3),
        },
        { expectedVersion: debtOf(s, LENT).version },
      );
    expect(rejection(s, waive(2001))).toBe('debt:waiveTooLarge');
    s = apply(s, waive(1500));
    expect(states(s)).toEqual([[1500, 1000, 500]]);
    expect(owed(s, LENT)).toBe(99500);
    expect(income(s)).toBe(1000);
    expect(debtOf(s, LENT).lentCharges![0]!.waives).toHaveLength(1);
  });

  it('cancel only while nothing of the charge is paid; a correction never below what is paid', () => {
    let s = apply(start(), lend());
    const paidCharge = fresh();
    const unpaidCharge = fresh();
    s = apply(s, addCharge(s, 3000, day(1), paidCharge));
    s = apply(s, addCharge(s, 2000, day(2), unpaidCharge));
    s = apply(s, receive(1000, 1000, day(3)));
    const voidCharge = (chargeId: string) =>
      command(
        'debt.voidLentCharge',
        { debtId: LENT, chargeId, expectedOwedMinor: owed(s, LENT) },
        { expectedVersion: debtOf(s, LENT).version },
      );
    expect(rejection(s, voidCharge(paidCharge))).toBe('debt:chargePaid');
    s = apply(s, voidCharge(unpaidCharge));
    expect(owed(s, LENT)).toBe(99000 + 2000);
    const correct = (amountMinor: number) =>
      command(
        'debt.correctLentCharge',
        {
          debtId: LENT,
          chargeId: paidCharge,
          amountMinor,
          expectedOwedMinor: owed(s, LENT),
          ...day(1),
        },
        { expectedVersion: debtOf(s, LENT).version },
      );
    expect(rejection(s, correct(999))).toBe('debt:belowPaid');
    s = apply(s, correct(1500));
    expect(states(s)[0]).toEqual([1500, 1000, 500]);
    expect(debtOf(s, LENT).lentCharges![0]!.corrections).toHaveLength(1);
    expect(rejection(s, correct(1500))).toBe('debt:nothingToCorrect');
  });

  it('settling in full with an excess needs principal and charges paid in full', () => {
    let s = apply(start(), lend());
    s = apply(s, addCharge(s, 3000, day(1)));
    const withExcess = (principalMinor: number, chargeMinor: number) => {
      const c = receive(principalMinor, chargeMinor, day(2));
      return {
        ...c,
        payload: {
          ...c.payload,
          excess: { debtId: fresh(), movementId: fresh(), amountMinor: 500 },
        },
      };
    };
    expect(rejection(s, withExcess(100000, 2000))).toBe('debt:overpayment');
    s = apply(s, withExcess(100000, 3000));
    expect(owed(s, LENT)).toBe(0);
    expect(income(s)).toBe(3000);
    expect(s.debts.size).toBe(2);
  });

  it('a write-off takes unpaid charges with the principal, never as income', () => {
    let s = apply(start(), lend());
    s = apply(s, addCharge(s, 3000, day(1)));
    s = apply(s, receive(40000, 0, day(2)));
    s = apply(
      s,
      command(
        'debt.writeOff',
        { debtId: LENT, reason: null, ...day(3) },
        { expectedVersion: debtOf(s, LENT).version },
      ),
    );
    expect(debtOf(s, LENT).writeOff!.amountMinor).toBe(63000);
    expect(owed(s, LENT)).toBe(0);
    expect(income(s)).toBe(0);
  });

  it('early settlement is refused while charges on money lent are unpaid', () => {
    let s = apply(start(), lend());
    s = apply(s, addCharge(s, 3000, day(1)));
    expect(
      rejection(
        s,
        command(
          'debt.settleEarly',
          {
            settlementId: fresh(),
            debtId: LENT,
            walletId: CASH,
            movementId: fresh(),
            principalMinor: 103000,
            interest: null,
            rebates: [],
            discount: null,
            note: null,
            expectedRepaidMinor: 0,
            ...day(2),
          },
          { expectedVersion: debtOf(s, LENT).version },
        ),
      ),
    ).toBe('debt:lentChargesUnpaid');
  });
});

/** Small seeded PRNG (as financedPurchases.test.ts), so a failure reproduces. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('the extended ADR-021 invariant under random command sequences (ADR-048)', () => {
  it('holds after every accepted or refused command, with returns and forgiveness', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = mulberry32(seed);
      const pick = (n: number) => Math.floor(rnd() * n);
      let s = apply(start(), buy({ downPayment: downPayment(10000) }));
      for (let step = 0; step < 30; step++) {
        const debt = debtOf(s);
        const when = day(1 + pick(28));
        const active = settlementsOf(s).filter((x) => x.debtId === DEBT && x.status === 'posted');
        const refunds = [...s.refunds.values()].filter((r) => r.status === 'posted');
        const candidates: LedgerCommand[] = [
          pay(1 + pick(owed(s) + 2000), when),
          giveBack(s, { wallet: 1 + pick(30000) }, when),
          giveBack(s, { debt: 1 + pick(owed(s) + 2000) }, when),
          giveBack(s, { wallet: 1 + pick(10000), debt: 1 + pick(owed(s) + 1) }, when),
          command(
            'debt.forgive',
            {
              debtId: DEBT,
              forgivenessId: fresh(),
              amountMinor: 1 + pick(owed(s) + 2000),
              reason: null,
              expectedOwedMinor: owed(s),
              ...when,
            },
            { expectedVersion: debt.version },
          ),
          command(
            'financedPurchase.correct',
            {
              transactionId: PHONE,
              correctionId: fresh(),
              amountMinor: 1 + pick(200000),
              expectedRepaidMinor: settledOf(debt, settlementsOf(s)),
              ...when,
            },
            { expectedVersion: s.transactions.get(PHONE)!.version },
          ),
          command(
            'debt.writeOff',
            { debtId: DEBT, reason: null, ...when },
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
        if (refunds.length > 0) {
          const r = refunds[pick(refunds.length)]!;
          candidates.push(
            command('refund.void', { refundId: r.id }, { expectedVersion: r.version }),
          );
        }
        const live = (debt.forgiveness ?? []).filter((f) => f.cancelledAt === null);
        if (live.length > 0) {
          candidates.push(
            command(
              'debt.cancelForgiveness',
              { debtId: DEBT, forgivenessId: live[pick(live.length)]!.id },
              { expectedVersion: debt.version },
            ),
          );
        }
        const result = applyLedgerCommand(s, candidates[pick(candidates.length)]!, ids);
        if (result.outcome.ok) s = result.state;
        expectInvariant(s);
        expect(refundedOf(s)).toBeLessThanOrEqual(s.transactions.get(PHONE)!.amountMinor);
      }
    }
  });

  it('money lent: principal never income, charge income equals charge parts received', () => {
    const LENT = uuid(0x1300);
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = mulberry32(seed);
      const pick = (n: number) => Math.floor(rnd() * n);
      let s = apply(
        start(),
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
          ...WHEN,
        }),
      );
      for (let step = 0; step < 30; step++) {
        const debt = debtOf(s, LENT);
        const list = settlementsOf(s);
        const when = day(1 + pick(28));
        const charges = (debt.lentCharges ?? []).filter((k) => k.status === 'posted');
        const unpaid = lentChargesUnpaidOf(debt, list);
        const principalOwed = principalOwedOf(debt, list);
        const principal = pick(principalOwed + 1000);
        const chargePart = pick(unpaid + 500);
        const candidates: LedgerCommand[] = [
          command(
            'debt.addLentCharge',
            {
              debtId: LENT,
              chargeId: fresh(),
              kind: 'latePayment',
              amountMinor: 1 + pick(5000),
              note: null,
              ...when,
            },
            { expectedVersion: debt.version },
          ),
          command('debt.settle', {
            settlementId: fresh(),
            debtId: LENT,
            walletId: CASH,
            movementId: principal === 0 ? null : fresh(),
            principalMinor: principal,
            interest: null,
            charge:
              chargePart === 0
                ? null
                : { transactionId: fresh(), amountMinor: chargePart, categoryId: INCOME },
            excess: null,
            note: null,
            ...when,
          }),
          command(
            'debt.forgive',
            {
              debtId: LENT,
              forgivenessId: fresh(),
              amountMinor: 1 + pick(principalOwed + 1000),
              reason: null,
              expectedOwedMinor: outstandingOf(debt, list),
              ...when,
            },
            { expectedVersion: debt.version },
          ),
        ];
        if (charges.length > 0) {
          const k = charges[pick(charges.length)]!;
          candidates.push(
            command(
              'debt.waiveLentCharge',
              {
                debtId: LENT,
                chargeId: k.id,
                waiveId: fresh(),
                amountMinor: 1 + pick(3000),
                expectedOwedMinor: outstandingOf(debt, list),
                ...when,
              },
              { expectedVersion: debt.version },
            ),
            command(
              'debt.voidLentCharge',
              { debtId: LENT, chargeId: k.id, expectedOwedMinor: outstandingOf(debt, list) },
              { expectedVersion: debt.version },
            ),
          );
        }
        const active = list.filter((x) => x.debtId === LENT && x.status === 'posted');
        if (active.length > 0) {
          const x = active[pick(active.length)]!;
          candidates.push(
            command('debt.voidSettlement', { settlementId: x.id }, { expectedVersion: x.version }),
          );
        }
        const result = applyLedgerCommand(s, candidates[pick(candidates.length)]!, ids);
        if (result.outcome.ok) s = result.state;
        const after = debtOf(s, LENT);
        const now = settlementsOf(s).filter((x) => x.debtId === LENT && x.status === 'posted');
        const chargeParts = now.reduce((a, x) => a + (x.chargeMinor ?? 0), 0);
        expect(income(s)).toBe(chargeParts);
        expect(outstandingOf(after, now)).toBeGreaterThanOrEqual(0);
        expect(principalOwedOf(after, now)).toBeGreaterThanOrEqual(0);
        expect(lentChargesUnpaidOf(after, now)).toBeGreaterThanOrEqual(0);
        for (const k of lentChargeStates(after, now)) {
          expect(k.paidMinor).toBeLessThanOrEqual(k.amountMinor);
        }
        for (const p of owedTimeline(after, now)) expect(p.owedMinor).toBeGreaterThanOrEqual(0);
        // Cash: lent 1,000 out; principal and charge parts back in; nothing else moves it.
        const back = now.reduce((a, x) => a + x.principalMinor + (x.chargeMinor ?? 0), 0);
        expect(cash(s)).toBe(START - 100000 + back);
      }
    }
  });
});

describe('history uploaded at linking (EP-021 D2) with a Return (ADR-048)', () => {
  it('each part is checked against its own entry; a part that does not fit is refused', () => {
    let s = apply(start(), buy({ downPayment: downPayment(10000) }));
    s = apply(s, giveBack(s, { wallet: 20000, debt: 30000 }, day(5)));
    const parts = [...s.refunds.values()];
    expect(parts).toHaveLength(2);
    const purchase = s.transactions.get(PHONE)!;
    const context = { wallets: s.wallets, transactions: new Map([[PHONE, purchase]]) };
    const entries = (r: Refund) => s.entries.filter((e) => e.sourceId === r.id);
    for (const r of parts) {
      expect(checkBaselineRecord({ table: 'refunds', record: r }, entries(r), context)).toBeNull();
    }
    const offDebt = parts.find((r) => r.againstDebtId !== undefined)!;
    const cash = parts.find((r) => r.againstDebtId === undefined)!;
    // A cash part posted with no balance effect, or a debt part with one, does not match.
    const flipped = (r: Refund) =>
      entries(r).map((e) => ({ ...e, affectsBalance: !e.affectsBalance }));
    for (const r of [cash, offDebt]) {
      expect(checkBaselineRecord({ table: 'refunds', record: r }, flipped(r), context)).toMatch(
        /do not match/,
      );
    }
    // Off another debt, or off what is owed for an expense that is not financed.
    expect(
      checkBaselineRecord(
        { table: 'refunds', record: { ...offDebt, againstDebtId: uuid(0x9999) } },
        entries(offDebt),
        context,
      ),
    ).toMatch(/purchase's debt/);
    const plain = { ...purchase };
    delete plain.financedByDebtId;
    expect(
      checkBaselineRecord({ table: 'refunds', record: offDebt }, entries(offDebt), {
        ...context,
        transactions: new Map([[PHONE, plain]]),
      }),
    ).toMatch(/purchase's debt/);
    // A debt and a payment of a charge alone post no entries of their own.
    expect(s.entries.some((e) => e.sourceId === DEBT)).toBe(false);
  });
});
