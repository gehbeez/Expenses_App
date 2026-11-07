import type { LedgerEntry, Transaction, Wallet } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  addEntryToDayTotal,
  balanceFromDayTotals,
  dashboardSummary,
  openingBalance,
  walletBalance,
  walletDayTotalsOf,
} from '../src/index.ts';
import { uuid } from './ledgerFixtures.ts';

const CASH = uuid(1);
const BANK = uuid(2);

const entry = (
  n: number,
  walletId: string,
  localDate: string,
  deltaMinor: number,
  affectsBalance = true,
  entryType = 'EXPENSE',
) =>
  ({
    id: uuid(0x1000 + n),
    walletId,
    deltaMinor,
    affectsBalance,
    entryType,
    occurredLocalDate: localDate,
  }) as unknown as LedgerEntry;

const wallet = (id: string, currency = 'SAR') =>
  ({ id, currency, deletedAt: null }) as unknown as Wallet;

/** A fixed pseudo-random sequence, so a failure repeats. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function randomEntries(seed: number, count: number): LedgerEntry[] {
  const next = random(seed);
  return Array.from({ length: count }, (_, i) =>
    entry(
      i,
      next() < 0.8 ? CASH : BANK,
      `2026-${String(1 + Math.floor(next() * 12)).padStart(2, '0')}-${String(1 + Math.floor(next() * 28)).padStart(2, '0')}`,
      Math.floor(next() * 200_001) - 100_000,
      next() > 0.1,
    ),
  );
}

describe('daily wallet totals (ADR-037)', () => {
  it('give the same balance as summing the entries, in any order', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const entries = randomEntries(seed, 2000);
      const totals = walletDayTotalsOf(entries);
      for (const id of [CASH, BANK]) {
        expect(balanceFromDayTotals(totals, id)).toBe(walletBalance(entries, id));
      }
      expect(totals.reduce((sum, t) => sum + t.entryCount, 0)).toBe(entries.length);
      expect(walletDayTotalsOf([...entries].reverse())).toEqual(totals);
    }
  });

  it('give S02 the same opening and closing as summing the entries, for any period', () => {
    const entries = randomEntries(9, 2000);
    const totals = walletDayTotalsOf(entries);
    const sum = (test: (e: LedgerEntry) => boolean) =>
      entries.reduce((s, e) => (e.affectsBalance && test(e) ? s + e.deltaMinor : s), 0);
    const periods = [
      { from: '2026-03-01', to: '2026-03-31' },
      { from: '2026-02-08', to: '2026-02-14' },
      { from: '2026-05-15', to: '2026-05-15' },
      { from: '2025-01-01', to: '2025-12-31' },
      { from: '2027-01-01', to: '2027-01-31' },
    ];
    for (const period of periods) {
      const summary = dashboardSummary({
        currency: 'SAR',
        period,
        wallets: [wallet(CASH), wallet(BANK)],
        dayTotals: totals,
        transactions: [] as Transaction[],
        categories: [],
      });
      expect(summary.openingMinor).toBe(sum((e) => e.occurredLocalDate < period.from));
      expect(summary.closingMinor).toBe(sum((e) => e.occurredLocalDate <= period.to));
    }
  });

  it('leave out wallets of another currency', () => {
    const totals = walletDayTotalsOf([
      entry(1, CASH, '2026-03-01', 100),
      entry(2, BANK, '2026-03-01', 999),
    ]);
    const summary = dashboardSummary({
      currency: 'SAR',
      period: { from: '2026-03-01', to: '2026-03-31' },
      wallets: [wallet(CASH), wallet(BANK, 'USD')],
      dayTotals: totals,
      transactions: [],
      categories: [],
    });
    expect(summary.closingMinor).toBe(100);
  });

  it('count an entry that does not affect the balance, without changing the balance', () => {
    const [day] = walletDayTotalsOf([entry(1, CASH, '2026-03-01', 500, false)]);
    expect(day).toEqual({
      walletId: CASH,
      localDate: '2026-03-01',
      balanceDeltaMinor: 0,
      entryCount: 1,
    });
  });

  it('count an entry type from a newer app by its flag, as the balance does (ADR-018)', () => {
    const entries = [
      entry(1, CASH, '2026-03-01', 10000, true, 'OPENING'),
      entry(2, CASH, '2026-03-02', -1500, true, 'FUTURE_TYPE'),
    ];
    expect(balanceFromDayTotals(walletDayTotalsOf(entries), CASH)).toBe(
      walletBalance(entries, CASH),
    );
    expect(openingBalance(entries, CASH)).toBe(10000);
  });

  it('net out a reversal on the same day', () => {
    const totals = walletDayTotalsOf([
      entry(1, CASH, '2026-03-01', -700),
      entry(2, CASH, '2026-03-01', 700, true, 'REVERSAL'),
    ]);
    expect(totals).toHaveLength(1);
    expect(totals[0]).toMatchObject({ balanceDeltaMinor: 0, entryCount: 2 });
  });

  it('reject a day total outside the safe-integer range', () => {
    const current = addEntryToDayTotal(null, entry(1, CASH, '2026-03-01', Number.MAX_SAFE_INTEGER));
    expect(() => addEntryToDayTotal(current, entry(2, CASH, '2026-03-01', 1))).toThrow();
  });
});
