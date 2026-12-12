// EP-041 (ADR-032 as amended; Batch 11 D12, O2): statement and due dates, and the five credit
// figures worked out from the wallet's own entries.
import { describe, expect, it } from 'vitest';
import {
  cardExpired,
  creditFigures,
  cycleTotals,
  dayInMonth,
  statementCycle,
  type CardEntry,
} from '../src/index.ts';

describe('statementCycle', () => {
  it('finds the last and next statement and the due date after it', () => {
    expect(statementCycle(5, 25, '2026-12-11')).toEqual({
      lastStatement: '2026-12-05',
      previousStatement: '2026-11-05',
      nextStatement: '2027-01-05',
      dueDate: '2026-12-25',
    });
  });

  it('before this month statement day, uses last month; due day before statement day is next month', () => {
    expect(statementCycle(20, 10, '2026-12-11')).toEqual({
      lastStatement: '2026-11-20',
      previousStatement: '2026-10-20',
      nextStatement: '2026-12-20',
      dueDate: '2026-12-10',
    });
  });

  it('a missing day falls on the month last day, across leap years and year ends', () => {
    expect(statementCycle(31, 31, '2024-02-29').lastStatement).toBe('2024-02-29');
    expect(statementCycle(31, 31, '2024-02-29').dueDate).toBe('2024-03-31');
    expect(statementCycle(30, 15, '2027-01-10')).toMatchObject({
      lastStatement: '2026-12-30',
      previousStatement: '2026-11-30',
      nextStatement: '2027-01-30',
      dueDate: '2027-01-15',
    });
    expect(dayInMonth(2026, 14, 31)).toBe('2027-02-28');
    expect(dayInMonth(2027, 0, 31)).toBe('2026-12-31');
  });
});

const entry = (
  id: string,
  date: string,
  delta: number,
  entryType = 'POSTING',
  affectsBalance = true,
): CardEntry => ({ id, occurredLocalDate: date, deltaMinor: delta, entryType, affectsBalance });

describe('creditFigures', () => {
  const base = { limitMinor: 500000, lastStatement: '2026-12-05' };

  it('separates limit, outstanding, available, statement balance and what is left to pay', () => {
    const f = creditFigures({
      ...base,
      balanceMinor: -180000,
      statementEndBalanceMinor: -150000,
      entries: [
        entry('a', '2026-12-04', -150000),
        entry('pay', '2026-12-08', 50000),
        entry('buy', '2026-12-09', -80000),
      ],
    });
    expect(f).toEqual({
      limitMinor: 500000,
      outstandingMinor: 180000,
      availableMinor: 320000,
      overLimitMinor: null,
      statementBalanceMinor: 150000,
      statementInCredit: false,
      leftToPayMinor: 100000,
      creditsAfterStatementMinor: 50000,
    });
  });

  it('purchases after the statement never raise what is left to pay', () => {
    const f = creditFigures({
      ...base,
      balanceMinor: -400000,
      statementEndBalanceMinor: -100000,
      entries: [entry('buy', '2026-12-09', -300000)],
    });
    expect(f.leftToPayMinor).toBe(100000);
  });

  it('refunds count as credits; extra credit never makes it negative and stays in the balance', () => {
    const f = creditFigures({
      ...base,
      balanceMinor: 20000,
      statementEndBalanceMinor: -100000,
      entries: [
        entry('pay', '2026-12-06', 100000, 'POSTING'),
        entry('ref', '2026-12-07', 20000, 'REFUND'),
      ],
    });
    expect(f.leftToPayMinor).toBe(0);
    expect(f.outstandingMinor).toBe(0);
    expect(f.creditsAfterStatementMinor).toBe(120000);
  });

  it('counts each entry once; a voided payment cancels out; adjustments are not payments', () => {
    const f = creditFigures({
      ...base,
      balanceMinor: -100000,
      statementEndBalanceMinor: -100000,
      entries: [
        entry('pay', '2026-12-06', 60000),
        entry('pay', '2026-12-06', 60000),
        entry('void', '2026-12-07', -60000, 'REVERSAL'),
        entry('adj', '2026-12-08', 30000, 'ADJUSTMENT'),
        entry('unvoid-buy', '2026-12-08', 5000, 'REVERSAL'),
        entry('hidden', '2026-12-08', 9000, 'POSTING', false),
      ],
    });
    expect(f.creditsAfterStatementMinor).toBe(0);
    expect(f.leftToPayMinor).toBe(100000);
  });

  it('over the limit, and in credit at the statement', () => {
    const over = creditFigures({
      ...base,
      balanceMinor: -520000,
      statementEndBalanceMinor: 1000,
      entries: [],
    });
    expect(over.availableMinor).toBeNull();
    expect(over.overLimitMinor).toBe(20000);
    expect(over.statementInCredit).toBe(true);
    expect(over.statementBalanceMinor).toBe(0);
    const noLimit = creditFigures({
      ...base,
      limitMinor: null,
      balanceMinor: -1,
      statementEndBalanceMinor: 0,
      entries: [],
    });
    expect(noLimit.availableMinor).toBeNull();
    expect(noLimit.overLimitMinor).toBeNull();
  });
});

describe('cardExpired', () => {
  it('is expired only after the last day of its expiry month', () => {
    const card = { expiryMonth: 2, expiryYear: 2028 };
    expect(cardExpired(card, '2028-02-29')).toBe(false);
    expect(cardExpired(card, '2028-03-01')).toBe(true);
    expect(cardExpired({ expiryMonth: null, expiryYear: null }, '2099-01-01')).toBe(false);
  });
});

describe('cycleTotals', () => {
  const e = (
    id: string,
    date: string,
    deltaMinor: number,
    entryType = 'POSTING',
    sourceType = 'transaction',
  ): CardEntry => ({
    id,
    occurredLocalDate: date,
    deltaMinor,
    entryType,
    affectsBalance: true,
    sourceType,
  });

  it('counts spending, payments and refunds of the dates, each entry once', () => {
    const entries = [
      e('a', '2026-12-06', -30000),
      e('b', '2026-12-07', -5000),
      e('b-rev', '2026-12-07', 5000, 'REVERSAL'),
      e('c', '2026-12-08', 20000, 'POSTING', 'transfer'),
      e('d', '2026-12-09', 1000, 'REFUND', 'refund'),
      e('d', '2026-12-09', 1000, 'REFUND', 'refund'),
      e('adj', '2026-12-09', -700, 'ADJUSTMENT', 'wallet'),
      e('before', '2026-12-05', -999),
      e('after', '2027-01-06', -999),
    ];
    expect(cycleTotals(entries, '2026-12-06', '2027-01-05')).toEqual({
      spentMinor: 30000,
      paymentsMinor: 20000,
      refundsMinor: 1000,
    });
  });

  it('a voided payment and refund cancel out', () => {
    const entries = [
      e('p', '2026-12-08', 20000, 'POSTING', 'transfer'),
      e('p-rev', '2026-12-08', -20000, 'REVERSAL', 'transfer'),
      e('r', '2026-12-09', 1000, 'REFUND', 'refund'),
      e('r-rev', '2026-12-09', -1000, 'REVERSAL', 'refund'),
    ];
    expect(cycleTotals(entries, '2026-12-06', '2027-01-05')).toEqual({
      spentMinor: 0,
      paymentsMinor: 0,
      refundsMinor: 0,
    });
  });
});
