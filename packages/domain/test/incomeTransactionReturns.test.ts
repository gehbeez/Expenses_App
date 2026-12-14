// EP-116 (ADR-050): returning any income. Every check reads the stored records and ledger entries;
// the reports are EP-113's, fed by the shared line function.
import { describe, expect, it } from 'vitest';
import type { LedgerCommand, Refund } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  checkBaselineRecord,
  dashboardSummary,
  emptyLedger,
  flowTotals,
  incomeTransactionReturnLines,
  proportionalReturnLines,
  refundLines,
  returnableLines,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import { command, opening, sequentialIds, uuid, wallet } from './ledgerFixtures.ts';

const CASH = uuid(1);
const USD = uuid(3);
const SALARY = uuid(0x901);
const BONUS = uuid(0x902);
const GIFTS = uuid(0x903);
const INCOME = uuid(0x7000);
const ISSUED = '2027-03-01T09:00:00.000Z';
const ids = sequentialIds();
const late = <C extends LedgerCommand>(c: C): C => ({ ...c, issuedAt: ISSUED });

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, late(c), ids);
  if (!result.outcome.ok) throw new Error(`${c.type}: ${result.outcome.message}`);
  return result.state;
}

/** A refused command leaves the state as it was: no record, no entry, no balance change. */
function refused(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, late(c), ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  expect(result.state).toBe(state);
  return result.outcome.message;
}

const on = (month: number, d: number) => {
  const mm = String(month).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  return {
    occurredAt: `2026-${mm}-${dd}T06:00:00.000Z`,
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: `2026-${mm}-${dd}`,
  };
};

let next = 0x8000;
const fresh = () => uuid(next++);

const start = (): LedgerState =>
  apply(apply(emptyLedger([wallet(1, 'SAR'), wallet(3, 'USD')]), opening(1, 0)), opening(3, 0));

const incomeFields = {
  transactionId: INCOME,
  kind: 'income' as const,
  walletId: CASH,
  categoryId: SALARY,
  amountMinor: 1_000_000,
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  ...on(10, 5),
};

const withIncome = (fields: Record<string, unknown> = {}) =>
  apply(start(), command('transaction.record', { ...incomeFields, ...fields }));

const SPLIT = [
  { categoryId: SALARY, amountMinor: 700_000, note: null },
  { categoryId: BONUS, amountMinor: 300_000, note: null },
];

function returnOf(
  amountMinor: number,
  extra: Partial<Extract<LedgerCommand, { type: 'income.return' }>['payload']> = {},
) {
  return command('income.return', {
    refundId: fresh(),
    transactionId: INCOME,
    walletId: CASH,
    amountMinor,
    appliedAmountMinor: null,
    rate: null,
    rateDate: null,
    lines: null,
    note: null,
    ...on(11, 2),
    ...extra,
  });
}

const refundsOf = (s: LedgerState) => [...s.refunds.values()];
const balance = (s: LedgerState, id = CASH) => walletBalance(s.entries, id);

function income(s: LedgerState, from: string, to: string) {
  const summary = dashboardSummary({
    currency: 'SAR',
    period: { from, to },
    wallets: [...s.wallets.values()],
    dayTotals: [],
    transactions: [...s.transactions.values()],
    categories: [],
    refunds: refundLines(refundsOf(s), s.transactions),
    incomeReturns: incomeTransactionReturnLines(refundsOf(s), s.transactions),
  });
  return {
    gross: summary.grossIncomeMinor,
    returned: summary.incomeReturnsMinor,
    net: summary.incomeMinor,
    expenses: summary.expenseMinor,
  };
}

describe('EP-116: a return of income', () => {
  it('posts one INCOME_RETURN entry, keeps the income and lowers net income in its own month', () => {
    const before = withIncome();
    const s = apply(before, returnOf(250_000));
    const [refund] = refundsOf(s);
    expect(refund).toMatchObject({
      returnsIncome: true,
      originalTransactionId: INCOME,
      categoryId: null,
      schemaVersion: 4,
      appliedAmountMinor: 250_000,
      appliedCurrency: 'SAR',
      status: 'posted',
    });
    expect(refund?.againstDebtId).toBeUndefined();
    const own = s.entries.filter((e) => e.sourceId === refund!.id);
    expect(own.map((e) => [e.entryType, e.deltaMinor])).toEqual([['INCOME_RETURN', -250_000]]);
    // The income is untouched: same record and version.
    expect(s.transactions.get(INCOME)).toEqual(before.transactions.get(INCOME));
    expect(balance(s)).toBe(750_000);
    // October keeps its gross income; November shows the return, net below zero.
    expect(income(s, '2026-10-01', '2026-10-31')).toEqual({
      gross: 1_000_000,
      returned: 0,
      net: 1_000_000,
      expenses: 0,
    });
    expect(income(s, '2026-11-01', '2026-11-30')).toEqual({
      gross: 0,
      returned: 250_000,
      net: -250_000,
      expenses: 0,
    });
    // Never an expense refund.
    expect(refundLines(refundsOf(s), s.transactions)).toEqual([]);
  });

  it('allows full, partial and several returns up to what was received; one unit more is refused', () => {
    let s = apply(withIncome(), returnOf(400_000));
    s = apply(s, returnOf(600_000));
    expect(balance(s)).toBe(0);
    expect(refused(s, returnOf(1))).toBe('refund:overCap');
    const one = apply(withIncome(), returnOf(1_000_000));
    expect(refused(one, returnOf(1))).toBe('refund:overCap');
    expect(refused(withIncome(), returnOf(1_000_001))).toBe('refund:overCap');
  });

  it("refuses a date before the income or in the future, and allows the income's own day", () => {
    expect(refused(withIncome(), returnOf(1, on(10, 4)))).toBe('refund:beforeOriginal');
    apply(withIncome(), returnOf(1, on(10, 5)));
    const future = { ...returnOf(1), issuedAt: '2026-11-01T09:00:00.000Z' };
    expect(applyLedgerCommand(withIncome(), future, ids).outcome).toMatchObject({
      ok: false,
      message: 'refund:future',
    });
  });

  it('voiding a return restores the balance and every income figure, and keeps the record', () => {
    const r = returnOf(250_000);
    let s = apply(withIncome(), r);
    s = apply(s, command('refund.void', { refundId: r.payload.refundId }, { expectedVersion: 0 }));
    const kept = s.refunds.get(r.payload.refundId);
    expect(kept?.status).toBe('void');
    expect(balance(s)).toBe(1_000_000);
    expect(income(s, '2026-11-01', '2026-11-30').returned).toBe(0);
    // Once voided, the full amount can be returned again.
    apply(s, returnOf(1_000_000));
  });

  it('cannot be edited or annotated: a correction is a void and a new return', () => {
    const r = returnOf(250_000);
    const s = apply(withIncome(), r);
    expect(
      refused(
        s,
        command(
          'refund.annotate',
          { refundId: r.payload.refundId, categoryId: null, note: 'x' },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('refund:incomeReturn');
  });

  it('a retry with the same key posts nothing more; the key with another command is refused', () => {
    const r = returnOf(250_000);
    const s = apply(withIncome(), r);
    const replay = applyLedgerCommand(s, late(r), ids);
    expect(replay.outcome.ok).toBe(true);
    expect(replay.replayed).toBe(true);
    expect(replay.state.entries).toHaveLength(s.entries.length);
    const reused = { ...late(r), payload: { ...r.payload, refundId: fresh() } };
    expect(applyLedgerCommand(s, reused, ids).outcome).toMatchObject({
      ok: false,
      code: 'IDEMPOTENCY_REPLAY',
    });
  });

  it("only income: an expense, a voided income and a payment's charge income are refused", () => {
    const expense = withIncome({ kind: 'expense' });
    expect(refused(expense, returnOf(1))).toBe('refund:originalNotIncome');
    const voided = apply(
      withIncome(),
      command('transaction.void', { transactionId: INCOME }, { expectedVersion: 0 }),
    );
    expect(refused(voided, returnOf(1))).toBe('refund:originalNotIncome');
  });
});

describe('EP-116: the income is protected while returns are active (safeguard 6)', () => {
  const returned = () => apply(withIncome(), returnOf(400_000));
  const revise = (fields: Record<string, unknown>) =>
    command('transaction.revise', { ...incomeFields, ...fields }, { expectedVersion: 0 });

  it('refuses a void, an amount below what was returned, a later date and a flag change', () => {
    const s = returned();
    expect(
      refused(s, command('transaction.void', { transactionId: INCOME }, { expectedVersion: 0 })),
    ).toBe('refund:originalProtected');
    expect(refused(s, revise({ amountMinor: 399_999 }))).toBe('refund:originalProtected');
    expect(refused(s, revise(on(11, 3)))).toBe('refund:originalProtected');
    expect(refused(s, revise({ affectsBalance: false }))).toBe('refund:originalProtected');
    expect(refused(s, revise({ inReports: false }))).toBe('refund:originalProtected');
    expect(refused(s, revise({ walletId: USD }))).toMatch(/cannot change currency/);
    // Down to exactly what was returned is allowed.
    apply(s, revise({ amountMinor: 400_000 }));
  });

  it('allows a category or note change; the return follows the category', () => {
    const s = apply(
      returned(),
      command(
        'transaction.annotate',
        { transactionId: INCOME, categoryId: GIFTS, note: 'n', priority: null },
        { expectedVersion: 0 },
      ),
    );
    const lines = incomeTransactionReturnLines(refundsOf(s), s.transactions);
    expect(lines.map((l) => [l.categoryId, l.amountMinor])).toEqual([[GIFTS, 400_000]]);
  });

  it('refuses turning a returned single-category income into a split', () => {
    expect(
      refused(
        returned(),
        command(
          'transaction.annotate',
          {
            transactionId: INCOME,
            categoryId: null,
            note: null,
            priority: null,
            allocations: SPLIT,
          },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('refund:incomeReturnLines');
  });

  it('allows everything again once the return is voided', () => {
    const r = returnOf(400_000);
    let s = apply(withIncome(), r);
    s = apply(s, command('refund.void', { refundId: r.payload.refundId }, { expectedVersion: 0 }));
    apply(s, command('transaction.void', { transactionId: INCOME }, { expectedVersion: 0 }));
  });
});

describe('EP-116: split income (safeguard 3)', () => {
  const split = () => withIncome({ categoryId: null, allocations: SPLIT });

  it('stores the lines and counts each under its category', () => {
    const s = apply(
      split(),
      returnOf(100_000, {
        lines: [
          { categoryId: SALARY, amountMinor: 40_000 },
          { categoryId: BONUS, amountMinor: 60_000 },
        ],
      }),
    );
    const lines = incomeTransactionReturnLines(refundsOf(s), s.transactions);
    expect(lines.map((l) => [l.categoryId, l.amountMinor])).toEqual([
      [SALARY, 40_000],
      [BONUS, 60_000],
    ]);
    expect(returnableLines(s.transactions.get(INCOME)!, refundsOf(s))).toMatchObject([
      { categoryId: SALARY, returnedMinor: 40_000, returnableMinor: 660_000 },
      { categoryId: BONUS, returnedMinor: 60_000, returnableMinor: 240_000 },
    ]);
  });

  it('defaults to proportional lines, exact to the unit (largest remainder)', () => {
    const lines = returnableLines(split().transactions.get(INCOME)!, []);
    expect(proportionalReturnLines(lines, 1)).toEqual([{ categoryId: SALARY, amountMinor: 1 }]);
    expect(proportionalReturnLines(lines, 1001)).toEqual([
      { categoryId: SALARY, amountMinor: 701 },
      { categoryId: BONUS, amountMinor: 300 },
    ]);
    // Proportional to what is left: a line already given back in full gets nothing.
    const s = apply(
      split(),
      returnOf(300_000, { lines: [{ categoryId: BONUS, amountMinor: 300_000 }] }),
    );
    const left = returnableLines(s.transactions.get(INCOME)!, refundsOf(s));
    expect(proportionalReturnLines(left, 70_000)).toEqual([
      { categoryId: SALARY, amountMinor: 70_000 },
    ]);
  });

  it('refuses a line above what it received, missing lines and lines on a plain income', () => {
    expect(
      refused(split(), returnOf(300_001, { lines: [{ categoryId: BONUS, amountMinor: 300_001 }] })),
    ).toBe('refund:incomeReturnLines');
    expect(refused(split(), returnOf(1000))).toBe('refund:incomeReturnLines');
    expect(
      refused(withIncome(), returnOf(1000, { lines: [{ categoryId: SALARY, amountMinor: 1000 }] })),
    ).toBe('refund:incomeReturnLines');
    expect(
      refused(split(), returnOf(1000, { lines: [{ categoryId: GIFTS, amountMinor: 1000 }] })),
    ).toBe('refund:incomeReturnLines');
  });

  it('refuses split-line changes that would strand a return, and allows those that keep it', () => {
    const s = apply(
      split(),
      returnOf(200_000, { lines: [{ categoryId: BONUS, amountMinor: 200_000 }] }),
    );
    const annotate = (allocations: unknown) =>
      command(
        'transaction.annotate',
        // @ts-expect-error the test passes each shape on purpose
        { transactionId: INCOME, categoryId: null, note: null, priority: null, allocations },
        { expectedVersion: 0 },
      );
    // BONUS below what was returned of it.
    expect(
      refused(
        s,
        annotate([
          { categoryId: SALARY, amountMinor: 850_000, note: null },
          { categoryId: BONUS, amountMinor: 150_000, note: null },
        ]),
      ),
    ).toBe('refund:incomeReturnLines');
    // BONUS moved to another category.
    expect(
      refused(
        s,
        annotate([
          { categoryId: SALARY, amountMinor: 700_000, note: null },
          { categoryId: GIFTS, amountMinor: 300_000, note: null },
        ]),
      ),
    ).toBe('refund:incomeReturnLines');
    // Back to one category.
    expect(
      refused(
        s,
        command(
          'transaction.annotate',
          { transactionId: INCOME, categoryId: SALARY, note: null, priority: null },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('refund:incomeReturnLines');
    // Still enough on BONUS: allowed.
    apply(
      s,
      annotate([
        { categoryId: SALARY, amountMinor: 800_000, note: null },
        { categoryId: BONUS, amountMinor: 200_000, note: null },
      ]),
    );
  });
});

describe('EP-116: another currency (safeguard 4)', () => {
  it("stores both amounts and the rate; the cap is in the income's currency, the cash in the wallet's", () => {
    const s = apply(
      withIncome(),
      returnOf(10_000, {
        walletId: USD,
        appliedAmountMinor: 37_500,
        rate: '3.75',
        rateDate: '2026-11-02',
      }),
    );
    const [refund] = refundsOf(s);
    expect(refund).toMatchObject({
      amountMinor: 10_000,
      currency: 'USD',
      appliedAmountMinor: 37_500,
      appliedCurrency: 'SAR',
      rate: '3.75',
      rateDate: '2026-11-02',
    });
    expect(balance(s, USD)).toBe(-10_000);
    expect(balance(s)).toBe(1_000_000);
    expect(income(s, '2026-11-01', '2026-11-30').returned).toBe(37_500);
    expect(
      flowTotals([{ type: 'refund', refund: refund!, categoryId: SALARY, priority: null }]),
    ).toEqual([
      {
        currency: 'SAR',
        incomeMinor: 0,
        expenseMinor: 0,
        refundsMinor: 0,
        incomeReturnsMinor: 37_500,
      },
    ]);
    // What is left is counted in SAR.
    expect(refused(s, returnOf(962_501))).toBe('refund:overCap');
  });

  it("needs the amount in the income's currency; a rate within one currency is refused", () => {
    expect(refused(withIncome(), returnOf(10_000, { walletId: USD }))).toBe(
      'refund:amountOrRateNeeded',
    );
    expect(refused(withIncome(), returnOf(10_000, { rate: '1.5' }))).toBe('refund:appliedMismatch');
  });
});

describe('EP-116: balance-excluded income (P8)', () => {
  it("copies the income's flags, so the wallet balance does not move", () => {
    const s = apply(withIncome({ affectsBalance: false }), returnOf(100_000));
    const [refund] = refundsOf(s);
    expect(refund).toMatchObject({ affectsBalance: false, inReports: true });
    expect(balance(s)).toBe(0);
  });
});

describe('EP-116: history uploaded at linking', () => {
  it('checks a return of income against its income and its own entries', () => {
    const r = returnOf(250_000);
    const s = apply(withIncome(), r);
    const refund = s.refunds.get(r.payload.refundId) as Refund;
    const own = s.entries.filter((e) => e.sourceId === refund.id);
    const context = { wallets: s.wallets, transactions: s.transactions };
    expect(checkBaselineRecord({ table: 'refunds', record: refund }, own, context)).toBeNull();
    const wrong = own.map((e) => ({ ...e, deltaMinor: -1 }));
    expect(checkBaselineRecord({ table: 'refunds', record: refund }, wrong, context)).toMatch(
      /do not match/,
    );
  });
});

describe('EP-116: debt income (P2)', () => {
  const LENT = uuid(0x7100);
  const lent = () =>
    apply(
      apply(
        start(),
        command('debt.open', {
          debtId: LENT,
          direction: 'receivable',
          personId: null,
          counterpartyName: 'Sara',
          principalMinor: 100_000,
          currency: 'SAR',
          cash: null,
          dueDate: null,
          note: null,
          ...on(10, 1),
        }),
      ),
      command(
        'debt.addLentCharge',
        {
          debtId: LENT,
          chargeId: fresh(),
          kind: 'latePayment',
          amountMinor: 5_000,
          note: null,
          ...on(10, 2),
        },
        { expectedVersion: 0 },
      ),
    );
  const pay = (s: LedgerState, charge: boolean, interest: boolean) =>
    apply(
      s,
      command('debt.settle', {
        settlementId: fresh(),
        debtId: LENT,
        walletId: CASH,
        movementId: fresh(),
        principalMinor: 10_000,
        interest: interest
          ? { transactionId: uuid(0x7201), amountMinor: 2_000, categoryId: BONUS }
          : null,
        charge: charge
          ? { transactionId: uuid(0x7202), amountMinor: 5_000, categoryId: GIFTS }
          : null,
        excess: null,
        note: null,
        ...on(10, 5),
      }),
    );

  it("refuses a payment's charge income: it is returned on S15 only, never twice", () => {
    const s = pay(lent(), true, false);
    expect(refused(s, returnOf(1_000, { transactionId: uuid(0x7202) }))).toBe(
      'refund:chargeIncome',
    );
  });

  it('allows the interest received on a payment, and then the payment cannot be cancelled', () => {
    const s = apply(pay(lent(), false, true), returnOf(2_000, { transactionId: uuid(0x7201) }));
    const payment = [...s.debtSettlements.values()][0]!;
    expect(
      refused(
        s,
        command(
          'debt.voidSettlement',
          { settlementId: payment.id },
          { expectedVersion: payment.version },
        ),
      ),
    ).toBe('refund:originalProtected');
  });
});
