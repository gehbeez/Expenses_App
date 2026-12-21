import { describe, expect, it } from 'vitest';
import type { LedgerCommand, MovementPurpose, Wallet } from '@expense-planner/contracts';
import {
  CASH_FLOW_CLASSES,
  applyLedgerCommand,
  cashFlow,
  cashFlowClassOf,
  countsInReports,
  emptyLedger,
  operatingSavings,
  unreadableRecordCount,
  walletBalance,
  walletDayTotalsOf,
  walletHoldings,
  type LedgerState,
} from '../src/index.ts';
import {
  WHEN,
  command,
  expense,
  ok,
  opening,
  sequentialIds,
  transferPayload,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

// EP-049: the shared analytics core (ADR-024, dashboard-architecture.md §8).

const DAY = WHEN.occurredLocalDate;
const PERIOD = { from: DAY, to: DAY };

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PURPOSES: readonly MovementPurpose[] = [
  'DEBT_LEND',
  'DEBT_BORROW',
  'DEBT_REPAYMENT_IN',
  'DEBT_REPAYMENT_OUT',
  'ASSET_BUY',
  'ASSET_SELL',
  'HOLDING_BUY',
  'HOLDING_SELL',
];

const typed = (w: Wallet, type: Wallet['type'], extra: Partial<Wallet> = {}): Wallet => ({
  ...w,
  type,
  ...extra,
});

/** A reproducible run of records, edits, voids, transfers, movements and adjustments. */
function generated(seed: number): LedgerState {
  const rnd = mulberry32(seed);
  const int = (max: number) => Math.floor(rnd() * max);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)]!;
  const ids = sequentialIds();
  let next = 0x1000;
  let state = emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR'), wallet(3, 'USD')]);
  state = ok(state, opening(1, 50000), ids).state;
  state = ok(state, opening(3, 20000), ids).state;
  for (let step = 0; step < 60; step++) {
    const posted = [...state.transactions.values()].filter(
      (t) => t.status === 'posted' && t.transferId === null,
    );
    const movements = [...state.movements.values()].filter((m) => m.status === 'posted');
    const roll = int(8);
    let cmd: LedgerCommand;
    if (roll <= 2 || posted.length === 0) {
      cmd = expense(next++, pick([1, 2, 3]), 1 + int(30000), {
        kind: rnd() < 0.4 ? 'income' : 'expense',
        affectsBalance: rnd() < 0.8,
        inReports: rnd() < 0.85,
      });
    } else if (roll === 3) {
      const t = pick(posted);
      cmd =
        rnd() < 0.5
          ? command('transaction.void', { transactionId: t.id }, { expectedVersion: t.version })
          : command(
              'transaction.revise',
              {
                ...expense(
                  Number.parseInt(t.id.slice(-12), 16),
                  t.walletId === uuid(3) ? 3 : 1,
                  1 + int(9000),
                  {
                    kind: t.kind,
                  },
                ).payload,
              },
              { expectedVersion: t.version },
            );
    } else if (roll === 4) {
      const [from, to] = rnd() < 0.5 ? [1, 2] : [1, 3];
      const amount = 1 + int(20000);
      cmd = command(
        'transfer.record',
        transferPayload(next++, from, to, amount, to === 3 ? 1 + int(6000) : amount, {
          rate: to === 3 ? '3.75' : null,
          fee:
            rnd() < 0.4
              ? { transactionId: uuid(next++), amountMinor: 1 + int(500), categoryId: uuid(0xfee) }
              : null,
        }),
      );
    } else if (roll === 5) {
      cmd = command('movement.record', {
        movementId: uuid(next++),
        walletId: uuid(pick([1, 2, 3])),
        purpose: pick(PURPOSES),
        amountMinor: 1 + int(9000),
        subject: null,
        note: null,
        ...WHEN,
      });
    } else if (roll === 6 && movements.length > 0) {
      const m = pick(movements);
      cmd = command('movement.void', { movementId: m.id }, { expectedVersion: m.version });
    } else {
      cmd = command('wallet.adjustBalance', {
        walletId: uuid(pick([1, 2, 3])),
        targetBalanceMinor: int(100000) - 30000,
        ...WHEN,
      });
    }
    const result = applyLedgerCommand(state, cmd, ids);
    state = result.state;
  }
  return state;
}

describe('cashFlowClassOf (INV-D1)', () => {
  it('gives every known entry type exactly one class', () => {
    expect(cashFlowClassOf({ entryType: 'OPENING', sourceType: 'wallet' })).toBe('opening');
    expect(
      cashFlowClassOf({
        entryType: 'ADJUSTMENT',
        sourceType: 'wallet',
        adjustmentKind: 'openingCorrection',
      }),
    ).toBe('opening');
    expect(cashFlowClassOf({ entryType: 'ADJUSTMENT', sourceType: 'wallet' })).toBe('adjustment');
    expect(cashFlowClassOf({ entryType: 'POSTING', sourceType: 'transaction' })).toBe('operating');
    expect(cashFlowClassOf({ entryType: 'REFUND', sourceType: 'refund' })).toBe('operating');
    expect(cashFlowClassOf({ entryType: 'POSTING', sourceType: 'transfer' })).toBe('transfer');
    const classOf = (purpose: MovementPurpose) =>
      cashFlowClassOf({ entryType: purpose, sourceType: 'movement' });
    expect(classOf('ASSET_BUY')).toBe('capitalAsset');
    expect(classOf('ASSET_SELL')).toBe('capitalAsset');
    expect(classOf('HOLDING_BUY')).toBe('capitalInvestment');
    expect(classOf('HOLDING_SELL')).toBe('capitalInvestment');
    for (const p of [
      'DEBT_LEND',
      'DEBT_BORROW',
      'DEBT_REPAYMENT_IN',
      'DEBT_REPAYMENT_OUT',
    ] as const)
      expect(classOf(p)).toBe('capitalDebt');
  });

  it('gives a reversal the class of what it reverses', () => {
    const reversal = { entryType: 'REVERSAL', sourceType: 'movement' };
    expect(cashFlowClassOf(reversal, { entryType: 'HOLDING_BUY', sourceType: 'movement' })).toBe(
      'capitalInvestment',
    );
    expect(cashFlowClassOf({ entryType: 'REVERSAL', sourceType: 'transfer' })).toBe('transfer');
    expect(cashFlowClassOf({ entryType: 'REVERSAL', sourceType: 'transaction' })).toBe('operating');
  });

  it('never guesses an unknown type from a newer app (ADR-018)', () => {
    expect(cashFlowClassOf({ entryType: 'LOAN_FEE', sourceType: 'loan' })).toBe('other');
    expect(cashFlowClassOf({ entryType: 'GOLD_SWAP', sourceType: 'movement' })).toBe('other');
    expect(cashFlowClassOf({ entryType: 'NEW_KIND', sourceType: 'wallet' })).toBe('other');
    expect(CASH_FLOW_CLASSES).toHaveLength(8);
  });
});

describe('cashFlow on generated sequences', () => {
  for (const seed of [1, 2, 3, 7, 42, 99, 2026, 31337]) {
    it(`seed ${seed}: INV-D1, INV-D2, INV-D3, INV-D5 and INV-D13`, () => {
      const state = generated(seed);
      expect(state.movements.size).toBeGreaterThan(0);
      expect(state.transfers.size).toBeGreaterThan(0);
      const sar = new Set([uuid(1), uuid(2)]);
      for (const [currency, wallets] of [
        ['SAR', sar],
        ['USD', new Set([uuid(3)])],
      ] as const) {
        const flow = cashFlow({
          entries: state.entries,
          walletIds: wallets,
          currency,
          period: PERIOD,
        });
        // INV-D2: the classes sum to closing minus opening.
        const sum = CASH_FLOW_CLASSES.reduce((total, c) => total + flow.classes[c], 0);
        expect(sum).toBe(flow.closingMinor - flow.openingMinor);
        // INV-D13: closing equals the wallets' balances.
        const balances = [...wallets].reduce((t, id) => t + walletBalance(state.entries, id), 0);
        expect(flow.closingMinor).toBe(balances);
        expect(flow.classes.other).toBe(0);

        // INV-D3: operating savings minus operating cash = counted transactions that do not
        // affect the balance, minus balance-affecting ones left out of reports.
        let savings = 0;
        let counterNotInBalance = 0;
        let balanceNotCounted = 0;
        for (const t of state.transactions.values()) {
          if (t.currency !== currency || t.status !== 'posted') continue;
          const signed = t.kind === 'income' ? t.amountMinor : -t.amountMinor;
          const counted = countsInReports(t, { includeBalanceExcluded: true });
          if (counted) savings += signed;
          if (counted && !t.affectsBalance) counterNotInBalance += signed;
          if (!counted && t.affectsBalance) balanceNotCounted += signed;
        }
        expect(savings - flow.classes.operating).toBe(counterNotInBalance - balanceNotCounted);

        // INV-D5: movements are capital, never operating.
        let capital = 0;
        for (const m of state.movements.values()) {
          if (m.status !== 'posted' || m.currency !== currency) continue;
          capital += state.entries
            .filter((e) => e.sourceId === m.id && e.entryType !== 'REVERSAL')
            .reduce((t, e) => t + e.deltaMinor, 0);
        }
        expect(
          flow.classes.capitalAsset + flow.classes.capitalInvestment + flow.classes.capitalDebt,
        ).toBe(capital);
      }
    });
  }

  it('INV-D4: same-currency transfers sum to zero across wallets', () => {
    const ids = sequentialIds();
    let state = emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR')]);
    state = ok(state, opening(1, 10000), ids).state;
    state = ok(state, command('transfer.record', transferPayload(0x900, 1, 2, 4000)), ids).state;
    const flow = cashFlow({
      entries: state.entries,
      walletIds: new Set([uuid(1), uuid(2)]),
      currency: 'SAR',
      period: PERIOD,
    });
    expect(flow.classes.transfer).toBe(0);
    expect(flow.classes.opening).toBe(10000);
  });

  it('INV-D14: a credit card repayment is a transfer and adds no expense', () => {
    const ids = sequentialIds();
    const bank = typed(wallet(1, 'SAR'), 'bank');
    const card = typed(wallet(2, 'SAR'), 'credit');
    let state = emptyLedger([bank, card]);
    state = ok(state, opening(1, 100000), ids).state;
    state = ok(state, expense(0x700, 2, 25000), ids).state;
    state = ok(state, command('transfer.record', transferPayload(0x701, 1, 2, 25000)), ids).state;
    const flow = cashFlow({
      entries: state.entries,
      walletIds: new Set([uuid(1), uuid(2)]),
      currency: 'SAR',
      period: PERIOD,
    });
    expect(flow.classes.operating).toBe(-25000);
    expect(flow.classes.transfer).toBe(0);
    const expenses = [...state.transactions.values()].filter(
      (t) => t.kind === 'expense' && countsInReports(t, { includeBalanceExcluded: true }),
    );
    expect(expenses.map((t) => t.amountMinor)).toEqual([25000]);
    expect(walletBalance(state.entries, uuid(2))).toBe(0);
  });

  it('puts entries before the period into the opening and after it nowhere', () => {
    const ids = sequentialIds();
    let state = emptyLedger([wallet(1, 'SAR')]);
    state = ok(state, opening(1, 1000), ids).state;
    const later = {
      ...WHEN,
      occurredAt: '2026-12-02T09:00:00.000Z',
      occurredLocalDate: '2026-12-02',
    };
    state = ok(state, expense(0x800, 1, 300, later), ids).state;
    const walletIds = new Set([uuid(1)]);
    const dec = cashFlow({
      entries: state.entries,
      walletIds,
      currency: 'SAR',
      period: { from: '2026-12-01', to: '2026-12-31' },
    });
    expect(dec).toMatchObject({ openingMinor: 1000, closingMinor: 700 });
    expect(dec.classes.operating).toBe(-300);
    const nov = cashFlow({ entries: state.entries, walletIds, currency: 'SAR', period: PERIOD });
    expect(nov).toMatchObject({ openingMinor: 0, closingMinor: 1000 });
  });
});

describe('operatingSavings (ADR-024)', () => {
  it('returns the net amount and the rate in basis points', () => {
    expect(operatingSavings(10000, 7500)).toEqual({ netMinor: 2500, rateBp: 2500 });
    expect(operatingSavings(30000, 10000)).toEqual({ netMinor: 20000, rateBp: 6667 });
    expect(operatingSavings(10000, 12000)).toEqual({ netMinor: -2000, rateBp: -2000 });
  });

  it('has no rate without income, and allows net expenses below zero (ADR-025)', () => {
    expect(operatingSavings(0, 5000)).toEqual({ netMinor: -5000, rateBp: null });
    expect(operatingSavings(1000, -400)).toEqual({ netMinor: 1400, rateBp: 14000 });
  });

  it('rounds half away from zero, also below zero', () => {
    expect(operatingSavings(3, 2).rateBp).toBe(3333);
    expect(operatingSavings(20000, 10001).rateBp).toBe(5000); // 4999.5
    expect(operatingSavings(20000, 30001).rateBp).toBe(-5001); // -5000.5
  });
});

describe('walletHoldings (§8, ADR-026, INV-D18)', () => {
  const ids = sequentialIds();
  const wallets: Wallet[] = [
    typed(wallet(1, 'SAR'), 'cash'),
    typed(wallet(2, 'SAR'), 'bank'),
    typed(wallet(3, 'SAR'), 'other'),
    { ...typed(wallet(4, 'SAR'), 'other'), includeInAvailableCash: true },
    { ...typed(wallet(5, 'SAR'), 'bank'), isRestricted: true },
    typed(wallet(6, 'SAR', true), 'bank'),
    typed(wallet(7, 'SAR'), 'credit'),
    typed(wallet(8, 'SAR'), 'credit'),
    typed(wallet(9, 'SAR'), 'cash', { deletedAt: WHEN.occurredAt }),
    typed(wallet(10, 'USD'), 'cash'),
  ];
  let state = emptyLedger(wallets.map((w) => ({ ...w, deletedAt: null, archivedAt: null })));
  const openings = [100, 200, 400, 800, 1600, 3200, -5000, 700, 9999, 50];
  openings.forEach((amount, i) => {
    state = ok(state, opening(i + 1, amount), ids).state;
  });
  const totals = walletDayTotalsOf(state.entries);

  it('separates available cash, holdings, restricted and credit', () => {
    expect(walletHoldings(wallets, totals, 'SAR')).toEqual({
      currency: 'SAR',
      // Cash, bank and the `other` wallet marked available; not restricted, archived or credit.
      availableCashMinor: 100 + 200 + 800,
      holdingsMinor: 100 + 200 + 400 + 800 + 1600 + 3200,
      restrictedMinor: 1600,
      investmentMinor: null,
      creditBalanceMinor: -5000 + 700,
      // One card's credit balance does not hide another's debt (DECISIONS.md, EP-064).
      creditOwedMinor: 5000,
      hasCredit: true,
    });
  });

  it('INV-D18: holdings plus credit balances equal the S06 total', () => {
    const view = walletHoldings(wallets, totals, 'SAR');
    const s06 = wallets
      .filter((w) => w.currency === 'SAR' && w.deletedAt === null)
      .reduce((t, w) => t + walletBalance(state.entries, w.id), 0);
    expect(view.holdingsMinor + view.creditBalanceMinor).toBe(s06);
  });

  it('counts only the chosen currency, and nothing when no wallet is restricted', () => {
    expect(walletHoldings(wallets, totals, 'USD')).toMatchObject({
      availableCashMinor: 50,
      holdingsMinor: 50,
      restrictedMinor: null,
      hasCredit: false,
    });
  });

  it('EP-043: an investment wallet leaves available cash and stays once in holdings (ADR-031)', () => {
    const period = {
      id: wallets[1]!.id,
      startedAt: WHEN.occurredAt,
      costCurrency: 'USD' as const,
      openingCostMinor: null,
    };
    const tracked = wallets.map((w) =>
      w.id === wallets[1]!.id ? { ...w, investmentPeriods: [{ ...period, endedAt: null }] } : w,
    );
    const view = walletHoldings(tracked, totals, 'SAR');
    expect(view.availableCashMinor).toBe(100 + 800);
    expect(view.investmentMinor).toBe(200);
    expect(view.holdingsMinor).toBe(100 + 200 + 400 + 800 + 1600 + 3200);
    // Tracking ended: back in available cash, with no investment line.
    const ended = wallets.map((w) =>
      w.id === wallets[1]!.id
        ? { ...w, investmentPeriods: [{ ...period, endedAt: '2026-11-03T09:00:00.000Z' }] }
        : w,
    );
    expect(walletHoldings(ended, totals, 'SAR')).toMatchObject({
      availableCashMinor: 100 + 200 + 800,
      investmentMinor: null,
    });
  });

  it('ignores the classification fields on a credit wallet', () => {
    const card = { ...typed(wallet(7, 'SAR'), 'credit'), includeInAvailableCash: true } as Wallet;
    const view = walletHoldings([card], totals, 'SAR');
    expect(view.availableCashMinor).toBe(0);
    expect(view.creditOwedMinor).toBe(5000);
  });
});

describe('unreadableRecordCount (INV-D17)', () => {
  const record = (extra = {}) => ({
    schemaVersion: 2,
    occurredLocalDate: DAY,
    deletedAt: null,
    kind: 'expense',
    ...extra,
  });
  const kinds = new Set(['income', 'expense']);

  it('counts newer versions and unknown kinds in the period only', () => {
    const records = [
      record(),
      record({ schemaVersion: 3 }),
      record({ kind: 'allocation' }),
      record({ schemaVersion: 3, occurredLocalDate: '2026-12-01' }),
      record({ schemaVersion: 3, deletedAt: WHEN.occurredAt }),
    ];
    expect(unreadableRecordCount(records, 2, PERIOD, kinds)).toBe(2);
    expect(unreadableRecordCount(records, 3, PERIOD, kinds)).toBe(1);
    expect(unreadableRecordCount([record({ kind: undefined })], 2, PERIOD)).toBe(0);
  });
});
