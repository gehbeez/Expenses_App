// EP-057 (S21): the pure rules behind the Debt & Installment dashboard's period figures and its
// Debt-related filter. Worked examples through the stored records are in the application tests.
import { describe, expect, it } from 'vitest';
import type { Debt, DebtSettlement, Refund, Transaction } from '@expense-planner/contracts';
import {
  debtPeriodFigures,
  debtRepaymentProgress,
  debtTransactionKinds,
  isDebtRelated,
} from '../src/index.ts';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const at = (date: string) => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});
const meta = {
  ownerId: id(900),
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: id(901),
};
const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };

function debt(n: number, over: Partial<Debt> = {}): Debt {
  return {
    ...meta,
    ...at('2026-11-02'),
    id: id(n),
    direction: 'payable',
    personId: null,
    counterpartyName: 'Bank',
    principalMinor: 100000,
    currency: 'SAR',
    walletId: id(800),
    movementId: id(n + 500),
    dueDate: null,
    note: null,
    writeOff: null,
    status: 'posted',
    ...over,
  };
}

function payment(n: number, debtId: string, over: Partial<DebtSettlement> = {}): DebtSettlement {
  return {
    ...meta,
    ...at('2026-11-10'),
    id: id(n),
    debtId,
    walletId: id(800),
    currency: 'SAR',
    principalMinor: 10000,
    movementId: id(n + 500),
    interestMinor: null,
    interestTransactionId: null,
    note: null,
    status: 'posted',
    ...over,
  };
}

const figures = (debts: Debt[], settlements: DebtSettlement[] = []) =>
  debtPeriodFigures({ debts, settlements, currency: 'SAR', period: NOVEMBER });

describe('debtPeriodFigures (EP-057)', () => {
  it('counts borrowed and lent cash on the debt date, payments on theirs, each once', () => {
    const loan = debt(1);
    const lent = debt(2, { direction: 'receivable', principalMinor: 40000 });
    const noCash = debt(3, { walletId: null, movementId: null });
    const f = figures(
      [loan, lent, noCash],
      [
        payment(10, loan.id, { interestMinor: 500, interestTransactionId: id(11) }),
        payment(12, lent.id, { principalMinor: 7000 }),
        payment(13, noCash.id, { ...at('2026-12-01') }),
      ],
    );
    expect(f.cash).toEqual({
      borrowedMinor: 100000,
      downPaymentsMinor: 0,
      principalRepaidMinor: 10000,
      interestPaidMinor: 500,
      chargesPaidMinor: 0,
      cashPaidMinor: 10500,
      lentMinor: 40000,
      principalReceivedMinor: 7000,
    });
  });

  it('leaves out voided, deleted and other-currency debts and voided payments', () => {
    const voided = debt(1, { status: 'void' });
    const deleted = debt(2, { deletedAt: '2026-11-03T00:00:00.000Z' });
    const dollars = debt(3, { currency: 'USD' });
    const live = debt(4, { walletId: null, movementId: null });
    const f = figures(
      [voided, deleted, dollars, live],
      [payment(10, live.id, { status: 'void' }), payment(11, voided.id)],
    );
    expect(f.cash.borrowedMinor).toBe(0);
    expect(f.cash.cashPaidMinor).toBe(0);
  });

  it('down payments and charges paid now are cash paid; added charges are not', () => {
    const purchase = debt(1, {
      walletId: null,
      movementId: null,
      downPaymentSettlementId: id(10),
      charges: [
        {
          id: id(20),
          kind: 'administrative',
          addedToDebt: false,
          amountMinor: 1500,
          transactionId: id(21),
          ...at('2026-11-02'),
          recordedAt: meta.createdAt,
          status: 'posted',
          rebates: [],
        },
        {
          id: id(22),
          kind: 'financing',
          addedToDebt: true,
          amountMinor: 6000,
          transactionId: id(23),
          ...at('2026-11-02'),
          recordedAt: meta.createdAt,
          status: 'posted',
          rebates: [
            { id: id(24), amountMinor: 1000, ...at('2026-11-20'), recordedAt: meta.createdAt },
          ],
        },
      ],
    });
    const f = figures([purchase], [payment(10, purchase.id, { principalMinor: 20000 })]);
    expect(f.cash).toMatchObject({
      downPaymentsMinor: 20000,
      principalRepaidMinor: 0,
      chargesPaidMinor: 1500,
      cashPaidMinor: 21500,
    });
    expect(f.nonCash.payable.rebatedMinor).toBe(1000);
  });

  it('non-cash reductions by kind and direction; cancelled and earlier write-offs count for nothing', () => {
    const owed = debt(1, {
      forgiveness: [
        {
          id: id(30),
          amountMinor: 500,
          ...at('2026-11-05'),
          reason: null,
          recordedAt: meta.createdAt,
          cancelledAt: null,
        },
        {
          id: id(31),
          amountMinor: 700,
          ...at('2026-11-06'),
          reason: null,
          recordedAt: meta.createdAt,
          cancelledAt: meta.createdAt,
        },
      ],
      writeOff: {
        amountMinor: 900,
        ...at('2026-11-07'),
        recordedAt: meta.createdAt,
        kind: 'settlementDiscount',
      },
      pastWriteOffs: [
        {
          amountMinor: 50000,
          ...at('2026-11-03'),
          recordedAt: meta.createdAt,
          reopenedAt: meta.createdAt,
        },
      ],
    });
    const lent = debt(2, {
      direction: 'receivable',
      writeOff: {
        amountMinor: 1200,
        ...at('2026-11-08'),
        recordedAt: meta.createdAt,
        kind: 'writeOff',
      },
      lentCharges: [
        {
          id: id(40),
          kind: 'latePayment',
          amountMinor: 3000,
          ...at('2026-11-04'),
          note: null,
          recordedAt: meta.createdAt,
          status: 'posted',
          waives: [
            { id: id(41), amountMinor: 400, ...at('2026-11-09'), recordedAt: meta.createdAt },
          ],
          corrections: [],
        },
      ],
    });
    const f = figures([owed, lent]);
    expect(f.nonCash.payable).toMatchObject({
      forgivenMinor: 500,
      writtenOffMinor: 0,
      settlementDiscountMinor: 900,
    });
    expect(f.nonCash.receivable).toMatchObject({ writtenOffMinor: 1200, waivedMinor: 400 });
  });

  it('progress counts cash paid only, never forgiveness', () => {
    const d = debt(1, {
      forgiveness: [
        {
          id: id(30),
          amountMinor: 500,
          ...at('2026-11-05'),
          reason: null,
          recordedAt: meta.createdAt,
          cancelledAt: null,
        },
      ],
    });
    expect(debtRepaymentProgress(d, [payment(10, d.id)], 89500)).toEqual({
      paidMinor: 10000,
      owedMinor: 89500,
    });
  });
});

describe('the Debt-related filter (EP-057, D4)', () => {
  const purchase = debt(1, {
    sourceTransactionId: id(50),
    charges: [
      {
        id: id(51),
        kind: 'financing',
        addedToDebt: true,
        amountMinor: 100,
        transactionId: id(52),
        ...at('2026-11-02'),
        recordedAt: meta.createdAt,
        status: 'posted',
        rebates: [],
      },
    ],
  });
  const paid = payment(60, purchase.id, {
    interestMinor: 100,
    interestTransactionId: id(61),
    chargeMinor: 50,
    chargeTransactionId: id(62),
  });
  const kinds = debtTransactionKinds([purchase], [paid]);
  const tx = (n: number) => ({
    type: 'transaction' as const,
    transaction: { id: id(n) } as Transaction,
  });
  const refund = (over: Partial<Refund>) => ({
    type: 'refund' as const,
    refund: { originalTransactionId: null, ...over } as Refund,
    categoryId: null,
    priority: null,
  });

  it('names the purchase, its charges, and each payment’s interest and charge income', () => {
    expect([...kinds.entries()].sort()).toEqual(
      [
        [id(50), 'purchase'],
        [id(52), 'charge'],
        [id(61), 'interest'],
        [id(62), 'charge'],
      ].sort(),
    );
  });

  it('matches those transactions and the refunds and returns of them, never anything else', () => {
    const ids = new Set(kinds.keys());
    expect(isDebtRelated(tx(50), ids)).toBe(true);
    expect(isDebtRelated(tx(61), ids)).toBe(true);
    expect(isDebtRelated(tx(99), ids)).toBe(false);
    expect(isDebtRelated(refund({ originalTransactionId: id(50) }), ids)).toBe(true);
    expect(isDebtRelated(refund({ originalTransactionId: id(99) }), ids)).toBe(false);
    expect(isDebtRelated(refund({ originalTransactionId: null }), ids)).toBe(false);
    // A charge return (ADR-049) is against its debt.
    expect(isDebtRelated(refund({ returnsIncome: true, againstDebtId: purchase.id }), ids)).toBe(
      true,
    );
    expect(isDebtRelated({ type: 'transfer', transfer: {} as never }, ids)).toBe(false);
  });
});
