// EP-016: debts and payments (ADR-004, ADR-019, ADR-021; Batch 6 plan).
import { describe, expect, it } from 'vitest';
import type { Debt, LedgerCommand } from '@expense-planner/contracts';
import {
  activeEntries,
  applyLedgerCommand,
  countsInReports,
  DEFAULT_REPORTING,
  debtStatus,
  debtTotals,
  emptyLedger,
  outstandingOf,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import { WHEN, command, opening, sequentialIds, uuid, wallet } from './ledgerFixtures.ts';

const CASH = uuid(1);
const USD = uuid(3);
const DEBT = uuid(0x700);
const FEES = uuid(0x900);
const ids = sequentialIds();

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result.state;
}

function rejection(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  return result.outcome.message;
}

const start = (): LedgerState =>
  apply(emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR'), wallet(3, 'USD')]), opening(1, 100000));

const open = (extra: Partial<LedgerCommand['payload']> = {}, key?: string) =>
  command(
    'debt.open',
    {
      debtId: DEBT,
      direction: 'receivable',
      personId: null,
      counterpartyName: 'Khalid',
      principalMinor: 50000,
      currency: 'SAR',
      cash: null,
      dueDate: null,
      note: null,
      ...WHEN,
      ...extra,
    } as never,
    key === undefined ? {} : { key },
  );

let next = 0x800;
const pay = (principalMinor: number, extra: Record<string, unknown> = {}) => {
  next += 3;
  return command('debt.settle', {
    settlementId: uuid(next),
    debtId: DEBT,
    walletId: CASH,
    movementId: uuid(next + 1),
    principalMinor,
    interest: null,
    excess: null,
    note: null,
    ...WHEN,
    ...extra,
  });
};

const debtOf = (s: LedgerState, id = DEBT): Debt => s.debts.get(id)!;
const outstanding = (s: LedgerState, id = DEBT) =>
  outstandingOf(debtOf(s, id), s.debtSettlements.values());
const cash = (s: LedgerState, id = CASH) => walletBalance(s.entries, id);

/** Income and expense as reports count them: movements never reach them (ADR-019). */
function reported(s: LedgerState): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const t of s.transactions.values()) {
    if (t.status !== 'posted' || !countsInReports(t, DEFAULT_REPORTING)) continue;
    if (t.kind === 'income') income += t.amountMinor;
    else expense += t.amountMinor;
  }
  return { income, expense };
}

describe('AT-08: partial settlement of a receivable', () => {
  it('500 SAR owed, 200 received: 300 outstanding, wallet +200, no income', () => {
    let s = apply(start(), open());
    expect(cash(s)).toBe(100000);
    expect(s.entries).toHaveLength(1);
    s = apply(s, pay(20000));
    expect(outstanding(s)).toBe(30000);
    expect(cash(s)).toBe(120000);
    expect(reported(s)).toEqual({ income: 0, expense: 0 });
    expect(debtStatus(debtOf(s), s.debtSettlements.values(), '2026-11-02')).toBe('partial');
  });

  it('a retried payment posts once', () => {
    let s = apply(start(), open());
    const payment = pay(20000);
    s = apply(s, payment);
    const again = applyLedgerCommand(s, payment, ids);
    expect(again.replayed).toBe(true);
    expect(again.state.entries).toHaveLength(s.entries.length);
    expect(outstanding(again.state)).toBe(30000);
  });
});

describe('opening a debt (ADR-004)', () => {
  it('posts nothing without cash', () => {
    const s = apply(start(), open());
    expect(s.entries).toHaveLength(1);
    expect(s.movements.size).toBe(0);
    expect(debtOf(s).status).toBe('posted');
  });

  it('lending from a wallet posts DEBT_LEND; borrowing into one posts DEBT_BORROW', () => {
    const lent = apply(start(), open({ cash: { walletId: CASH, movementId: uuid(0x701) } }));
    expect(cash(lent)).toBe(50000);
    expect(lent.movements.get(uuid(0x701))?.purpose).toBe('DEBT_LEND');
    expect(lent.movements.get(uuid(0x701))?.subject).toEqual({ type: 'debt', id: DEBT });
    const borrowed = apply(
      start(),
      open({ direction: 'payable', cash: { walletId: CASH, movementId: uuid(0x701) } }),
    );
    expect(cash(borrowed)).toBe(150000);
    expect(reported(borrowed)).toEqual({ income: 0, expense: 0 });
  });

  it('needs a person or a name, not both', () => {
    expect(rejection(start(), open({ counterpartyName: null }))).toBe('debt:counterparty');
    expect(rejection(start(), open({ personId: uuid(0x600) }))).toBe('debt:counterparty');
  });

  it('cash must be in the debt currency (D7)', () => {
    expect(rejection(start(), open({ cash: { walletId: USD, movementId: uuid(0x701) } }))).toBe(
      'debt:currency',
    );
  });

  it('a debt movement cannot be posted, revised or voided on its own', () => {
    const lent = apply(start(), open({ cash: { walletId: CASH, movementId: uuid(0x701) } }));
    const movement = {
      movementId: uuid(0x702),
      walletId: CASH,
      purpose: 'DEBT_LEND',
      amountMinor: 100,
      subject: { type: 'debt', id: DEBT },
      note: null,
      ...WHEN,
    } as const;
    expect(rejection(lent, command('movement.record', movement))).toBe('debt:movementProtected');
    expect(
      rejection(
        lent,
        command('movement.void', { movementId: uuid(0x701) }, { expectedVersion: 0 }),
      ),
    ).toBe('debt:movementProtected');
  });
});

describe('payments (ADR-021)', () => {
  it('overpayment is rejected', () => {
    const s = apply(start(), open());
    expect(rejection(s, pay(50001))).toBe('debt:overpayment');
    const after = apply(s, pay(30000));
    expect(rejection(after, pay(20001))).toBe('debt:overpayment');
  });

  it('the extra can become a new debt the other way, in the same command (ADR-004)', () => {
    const s = apply(
      apply(start(), open()),
      pay(50000, {
        excess: { debtId: uuid(0x710), movementId: uuid(0x711), amountMinor: 5000 },
      }),
    );
    expect(outstanding(s)).toBe(0);
    const opposite = debtOf(s, uuid(0x710));
    expect(opposite.direction).toBe('payable');
    expect(opposite.counterpartyName).toBe('Khalid');
    expect(outstanding(s, uuid(0x710))).toBe(5000);
    expect(cash(s)).toBe(155000);
    expect(s.movements.get(uuid(0x711))?.purpose).toBe('DEBT_BORROW');
  });

  it('with an excess, the principal must equal what is owed', () => {
    const s = apply(start(), open());
    const c = pay(40000, {
      excess: { debtId: uuid(0x710), movementId: uuid(0x711), amountMinor: 5000 },
    });
    expect(rejection(s, c)).toBe('debt:overpayment');
  });

  it('a payable is paid out with DEBT_REPAYMENT_OUT and interest as an expense', () => {
    const s = apply(
      apply(start(), open({ direction: 'payable' })),
      pay(10000, { interest: { transactionId: uuid(0x720), amountMinor: 1000, categoryId: FEES } }),
    );
    expect(outstanding(s)).toBe(40000);
    expect(cash(s)).toBe(89000);
    expect(reported(s)).toEqual({ income: 0, expense: 1000 });
    const interest = s.transactions.get(uuid(0x720))!;
    expect(interest.kind).toBe('expense');
    expect(interest.settlementId).toBeDefined();
  });

  it('interest received on a receivable is income (D6)', () => {
    const s = apply(
      apply(start(), open()),
      pay(10000, { interest: { transactionId: uuid(0x720), amountMinor: 700, categoryId: FEES } }),
    );
    expect(reported(s)).toEqual({ income: 700, expense: 0 });
    expect(cash(s)).toBe(110700);
  });

  it('a payment uses a wallet in the debt currency (D7)', () => {
    const s = apply(start(), open());
    expect(rejection(s, pay(100, { walletId: USD }))).toBe('debt:currency');
  });

  it('interest changes only with its payment', () => {
    const s = apply(
      apply(start(), open({ direction: 'payable' })),
      pay(10000, { interest: { transactionId: uuid(0x720), amountMinor: 1000, categoryId: FEES } }),
    );
    expect(
      rejection(
        s,
        command('transaction.void', { transactionId: uuid(0x720) }, { expectedVersion: 0 }),
      ),
    ).toBe('debt:interestProtected');
    // Recategorizing posts nothing and stays allowed (ADR-020, ADR-021).
    const annotated = apply(
      s,
      command(
        'transaction.annotate',
        { transactionId: uuid(0x720), categoryId: uuid(0x901), note: 'bank', priority: null },
        { expectedVersion: 0 },
      ),
    );
    expect(annotated.entries).toHaveLength(s.entries.length);
  });

  it('voiding a payment reverses its movement and interest together', () => {
    const payment = pay(10000, {
      interest: { transactionId: uuid(0x720), amountMinor: 1000, categoryId: FEES },
    });
    const paid = apply(apply(start(), open({ direction: 'payable' })), payment);
    const settlementId = (payment.payload as { settlementId: string }).settlementId;
    const s = apply(paid, command('debt.voidSettlement', { settlementId }, { expectedVersion: 0 }));
    expect(outstanding(s)).toBe(50000);
    expect(cash(s)).toBe(100000);
    expect(reported(s)).toEqual({ income: 0, expense: 0 });
    expect(s.transactions.get(uuid(0x720))?.status).toBe('void');
    const movement = paid.debtSettlements.get(settlementId)!.movementId!;
    expect(activeEntries(s.entries, movement)).toHaveLength(0);
    // The history stays: the payment is voided, not removed.
    expect(s.debtSettlements.get(settlementId)?.status).toBe('void');
  });
});

describe('changing and closing a debt', () => {
  it('principal never falls below what was paid', () => {
    const s = apply(apply(start(), open()), pay(20000));
    const revise = (principalMinor: number) =>
      command(
        'debt.revise',
        { debtId: DEBT, principalMinor, cash: null, ...WHEN },
        { expectedVersion: 0 },
      );
    expect(rejection(s, revise(19999))).toBe('debt:belowSettled');
    expect(outstanding(apply(s, revise(20000)))).toBe(0);
  });

  it('a revise reverses and replaces the opening movement (ADR-002)', () => {
    const s = apply(start(), open({ cash: { walletId: CASH, movementId: uuid(0x701) } }));
    const revised = apply(
      s,
      command(
        'debt.revise',
        {
          debtId: DEBT,
          principalMinor: 60000,
          cash: { walletId: uuid(2), movementId: uuid(0x701) },
          ...WHEN,
        },
        { expectedVersion: 0 },
      ),
    );
    expect(cash(revised)).toBe(100000);
    expect(cash(revised, uuid(2))).toBe(-60000);
    expect(revised.entries.filter((e) => e.entryType === 'REVERSAL')).toHaveLength(1);
    expect(debtOf(revised).version).toBe(1);
  });

  it('annotate changes who and when, posting nothing', () => {
    const s = apply(start(), open());
    const annotated = apply(
      s,
      command(
        'debt.annotate',
        {
          debtId: DEBT,
          personId: uuid(0x600),
          counterpartyName: null,
          dueDate: '2026-12-01',
          note: 'for the car',
        },
        { expectedVersion: 0 },
      ),
    );
    expect(annotated.entries).toHaveLength(s.entries.length);
    expect(debtOf(annotated)).toMatchObject({ personId: uuid(0x600), version: 1 });
    expect(debtStatus(debtOf(annotated), [], '2026-12-02')).toBe('overdue');
  });

  it('a debt with active payments cannot be voided; without them its movement is reversed', () => {
    const lent = apply(start(), open({ cash: { walletId: CASH, movementId: uuid(0x701) } }));
    const paid = apply(lent, pay(100));
    const voidIt = command('debt.void', { debtId: DEBT }, { expectedVersion: 0 });
    expect(rejection(paid, voidIt)).toBe('debt:hasSettlements');
    const voided = apply(lent, voidIt);
    expect(cash(voided)).toBe(100000);
    expect(debtOf(voided).status).toBe('void');
    expect(outstanding(voided)).toBe(0);
  });

  it('a write-off closes what is owed with no wallet effect, and Reopen undoes it (D8)', () => {
    const paid = apply(apply(start(), open()), pay(20000));
    const before = cash(paid);
    const written = apply(
      paid,
      command('debt.writeOff', { debtId: DEBT, ...WHEN }, { expectedVersion: 0 }),
    );
    expect(debtOf(written).writeOff?.amountMinor).toBe(30000);
    expect(outstanding(written)).toBe(0);
    expect(cash(written)).toBe(before);
    expect(written.entries).toHaveLength(paid.entries.length);
    expect(reported(written)).toEqual({ income: 0, expense: 0 });
    expect(debtStatus(debtOf(written), written.debtSettlements.values(), '2026-11-02')).toBe(
      'writtenOff',
    );
    expect(rejection(written, pay(100))).toBe('debt:writtenOff');
    const reopened = apply(
      written,
      command('debt.reopen', { debtId: DEBT }, { expectedVersion: 1 }),
    );
    expect(outstanding(reopened)).toBe(30000);
  });

  it('nothing to write off once settled', () => {
    const settled = apply(apply(start(), open()), pay(50000));
    expect(
      rejection(
        settled,
        command('debt.writeOff', { debtId: DEBT, ...WHEN }, { expectedVersion: 0 }),
      ),
    ).toBe('debt:nothingOwed');
  });
});

describe('the ADR-021 invariant after every step', () => {
  it('outstanding = principal - active payments - write-off, never below zero', () => {
    let s = apply(start(), open({ cash: { walletId: CASH, movementId: uuid(0x701) } }));
    const check = () => {
      const debt = debtOf(s);
      const paid = [...s.debtSettlements.values()]
        .filter((x) => x.status === 'posted')
        .reduce((sum, x) => sum + x.principalMinor, 0);
      expect(outstanding(s)).toBe(debt.principalMinor - paid - (debt.writeOff?.amountMinor ?? 0));
      expect(outstanding(s)).toBeGreaterThanOrEqual(0);
      // Lent 500 from Cash, then each payment came back into it.
      expect(cash(s)).toBe(100000 - 50000 + paid);
    };
    check();
    const first = pay(10000);
    s = apply(s, first);
    check();
    s = apply(s, pay(15000));
    check();
    s = apply(
      s,
      command(
        'debt.voidSettlement',
        { settlementId: (first.payload as { settlementId: string }).settlementId },
        { expectedVersion: 0 },
      ),
    );
    check();
    s = apply(s, pay(35000));
    check();
    expect(outstanding(s)).toBe(0);
  });
});

describe('debtTotals', () => {
  it('sums open debts per currency and direction, never converting', () => {
    let s = apply(start(), open());
    s = apply(
      s,
      open({ debtId: uuid(0x730), direction: 'payable', currency: 'USD', principalMinor: 700 }),
    );
    s = apply(s, pay(20000));
    expect(debtTotals(s.debts.values(), [...s.debtSettlements.values()])).toEqual([
      { currency: 'SAR', direction: 'receivable', outstandingMinor: 30000, count: 1 },
      { currency: 'USD', direction: 'payable', outstandingMinor: 700, count: 1 },
    ]);
  });
});
