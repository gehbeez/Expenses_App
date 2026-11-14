import { describe, expect, it } from 'vitest';
import type { LedgerCommand, Refund, RefundInput } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  budgetOverview,
  dashboardSummary,
  walletDayTotalsOf,
  emptyLedger,
  refundCountsInReports,
  refundLines,
  refundsOutstanding,
  rollUpByCategory,
  statistics,
  utilizationOf,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import {
  DEVICE,
  OWNER,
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

const ids = sequentialIds(0x300000);
const SAR = 1;
const USD = 2;
const ARCHIVED = 3;
const JACKET = 0x10;
const FOOD = uuid(0xc1);
const later = (date: string) => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: date,
});

const input = (id: number, amountMinor: number, extra: Partial<RefundInput> = {}): RefundInput => ({
  refundId: uuid(id),
  walletId: uuid(SAR),
  amountMinor,
  originalTransactionId: uuid(JACKET),
  categoryId: null,
  appliedAmountMinor: null,
  rate: null,
  rateDate: null,
  note: null,
  ...WHEN,
  ...extra,
});
const unlinked = (id: number, amountMinor: number, extra: Partial<RefundInput> = {}) =>
  input(id, amountMinor, { originalTransactionId: null, categoryId: FOOD, ...extra });

const apply = (state: LedgerState, c: LedgerCommand) => ok(state, c, ids).state;
const problem = (state: LedgerState, c: LedgerCommand) => {
  const { state: after, outcome } = applyLedgerCommand(state, c, ids);
  expect(after).toBe(state);
  return outcome.ok ? 'accepted' : outcome.message;
};
const record = (i: RefundInput, options = {}) => command('refund.record', i, options);
const balance = (s: LedgerState, n = SAR) => walletBalance(s.entries, uuid(n));
const refund = (s: LedgerState, id: number): Refund => {
  const found = s.refunds.get(uuid(id));
  if (!found) throw new Error('no refund');
  return found;
};

/** 1000 SAR opening, then a 300 SAR jacket: the catalog's scenario. */
function start(extra = {}): LedgerState {
  const wallets = [wallet(SAR, 'SAR'), wallet(USD, 'USD'), wallet(ARCHIVED, 'SAR', true)];
  let s = emptyLedger(wallets);
  s = apply(s, opening(SAR, 100000));
  s = apply(s, opening(USD, 0));
  return apply(s, expense(JACKET, SAR, 30000, { categoryId: FOOD, ...extra }));
}

describe('recording a linked refund (ADR-025)', () => {
  it('a partial refund, then another: wallet up, original and its entries unchanged', () => {
    const before = start();
    const original = before.transactions.get(uuid(JACKET));
    const entries = before.entries.filter((e) => e.sourceId === uuid(JACKET));
    let s = apply(before, record(input(0x20, 10000)));
    expect(balance(s)).toBe(80000);
    s = apply(s, record(input(0x21, 5000)));
    expect(balance(s)).toBe(85000);
    expect(s.transactions.get(uuid(JACKET))).toEqual(original);
    expect(s.entries.filter((e) => e.sourceId === uuid(JACKET))).toEqual(entries);

    const posted = s.entries.filter((e) => e.sourceType === 'refund');
    expect(posted.map((e) => [e.entryType, e.deltaMinor, e.schemaVersion])).toEqual([
      ['REFUND', 10000, 3],
      ['REFUND', 5000, 3],
    ]);
    expect(refundsOutstanding(original!, [...s.refunds.values()])).toEqual({
      refundedMinor: 15000,
      refundableMinor: 15000,
    });
  });

  it('a full refund is allowed, and a retry posts nothing', () => {
    const c = record(input(0x20, 30000));
    const s = apply(start(), c);
    expect(balance(s)).toBe(100000);
    const again = applyLedgerCommand(s, c, ids);
    expect(again.replayed).toBe(true);
    expect(again.state).toBe(s);
  });

  it('INV-D20: more than the original is rejected and changes nothing', () => {
    const s = apply(start(), record(input(0x20, 20000)));
    expect(problem(s, record(input(0x21, 10001)))).toBe('refund:overCap');
    expect(problem(start(), record(input(0x21, 30001)))).toBe('refund:overCap');
  });

  it('a voided refund frees its amount again', () => {
    let s = apply(start(), record(input(0x20, 30000)));
    s = apply(s, command('refund.void', { refundId: uuid(0x20) }, { expectedVersion: 0 }));
    expect(apply(s, record(input(0x21, 30000))).refunds.size).toBe(2);
  });

  it('cannot be dated before the original; the same day is fine', () => {
    const early = later('2026-10-31');
    expect(problem(start(), record(input(0x20, 100, early)))).toBe('refund:beforeOriginal');
    expect(balance(apply(start(), record(input(0x20, 100))))).toBe(70100);
  });

  it('copies the flags of an excluded expense, so no money appears', () => {
    const s = apply(start({ affectsBalance: false }), record(input(0x20, 10000)));
    expect(refund(s, 0x20).affectsBalance).toBe(false);
    expect(balance(s)).toBe(100000);
    const hidden = apply(start({ inReports: false }), record(input(0x20, 10000)));
    expect(refund(hidden, 0x20).inReports).toBe(false);
    expect(hidden.entries.at(-1)?.inReports).toBe(false);
  });

  it.each([['income', () => expense(0x30, SAR, 500, { kind: 'income' })]])(
    '%s is not refundable',
    (_name, make) => {
      const s = apply(start(), make());
      const c = record(input(0x20, 100, { originalTransactionId: uuid(0x30) }));
      expect(problem(s, c)).toBe('refund:originalNotExpense');
    },
  );

  it('a voided, missing, transfer or movement original is not refundable', () => {
    const voided = apply(
      start(),
      command('transaction.void', { transactionId: uuid(JACKET) }, { expectedVersion: 0 }),
    );
    expect(problem(voided, record(input(0x20, 100)))).toBe('refund:originalNotExpense');
    const missing = input(0x20, 100, { originalTransactionId: uuid(0x99) });
    expect(problem(start(), record(missing))).toBe('refund:originalNotExpense');
    const transfer = apply(
      start(),
      command('transfer.record', transferPayload(0x40, SAR, USD, 100, 30, { rate: '0.3' })),
    );
    const naming = input(0x20, 100, { originalTransactionId: uuid(0x40) });
    expect(problem(transfer, record(naming))).toBe('refund:originalNotExpense');
  });

  it('needs an active wallet; a reversal into an archived one is still possible', () => {
    const c = record(input(0x20, 100, { walletId: uuid(ARCHIVED) }));
    expect(problem(start(), c)).toContain('archived');
  });

  it('can go to another active wallet in the same currency', () => {
    const wallets = [wallet(SAR, 'SAR'), wallet(4, 'SAR')];
    let s = apply(emptyLedger(wallets), opening(SAR, 100000));
    s = apply(s, expense(JACKET, SAR, 30000, { categoryId: FOOD }));
    s = apply(s, record(input(0x20, 100, { walletId: uuid(4) })));
    expect(balance(s, 4)).toBe(100);
    expect(balance(s, SAR)).toBe(70000);
  });
});

describe('different currencies (ADR-025)', () => {
  const usd = (extra: Partial<RefundInput> = {}) =>
    input(0x20, 2666, { walletId: uuid(USD), ...extra });

  it('with no second amount it is rejected, and a rate alone is not used to infer one', () => {
    expect(problem(start(), record(usd()))).toBe('refund:amountOrRateNeeded');
    const rate = usd({ rate: '3.75', rateDate: '2026-11-01' });
    expect(problem(start(), record(rate))).toBe('refund:amountOrRateNeeded');
  });

  it('the wallet sees the cash; reports use the applied amount in the original currency', () => {
    const c = record(usd({ appliedAmountMinor: 10000, rate: '3.75', rateDate: '2026-11-01' }));
    const s = apply(start(), c);
    expect(balance(s, USD)).toBe(2666);
    expect(balance(s, SAR)).toBe(70000);
    expect(refund(s, 0x20)).toMatchObject({
      amountMinor: 2666,
      currency: 'USD',
      appliedAmountMinor: 10000,
      appliedCurrency: 'SAR',
      rate: '3.75',
    });
    const [line] = refundLines([refund(s, 0x20)], s.transactions);
    expect(line).toMatchObject({ currency: 'SAR', amountMinor: 10000, categoryId: FOOD });
  });

  it('the cap uses the applied amount', () => {
    const c = record(usd({ appliedAmountMinor: 30001 }));
    expect(problem(start(), c)).toBe('refund:overCap');
  });

  it('a different applied amount or a rate within one currency is rejected', () => {
    const same = record(input(0x20, 100, { appliedAmountMinor: 200 }));
    expect(problem(start(), same)).toBe('refund:appliedMismatch');
    const rate = record(input(0x20, 100, { rate: '1' }));
    expect(problem(start(), rate)).toBe('refund:appliedMismatch');
  });
});

describe('unlinked refunds (ADR-025)', () => {
  it('needs a category, has no cap, and counts in balance and reports', () => {
    const none = record(input(0x20, 100, { originalTransactionId: null }));
    expect(problem(start(), none)).toBe('refund:categoryRules');
    const s = apply(start(), record(unlinked(0x20, 999999)));
    expect(refund(s, 0x20)).toMatchObject({
      categoryId: FOOD,
      appliedAmountMinor: 999999,
      appliedCurrency: 'SAR',
      affectsBalance: true,
      inReports: true,
    });
    expect(refundLines([refund(s, 0x20)], s.transactions)[0]?.priority).toBeNull();
  });

  it('a linked refund cannot also name a category', () => {
    const c = record(input(0x20, 100, { categoryId: FOOD }));
    expect(problem(start(), c)).toBe('refund:categoryRules');
  });
});

describe('refund.link (ADR-025)', () => {
  const link = (extra = {}, options = { expectedVersion: 0 }) =>
    command(
      'refund.link',
      {
        refundId: uuid(0x20),
        originalTransactionId: uuid(JACKET),
        appliedAmountMinor: null,
        rate: null,
        rateDate: null,
        ...extra,
      },
      options,
    );

  it('posts nothing, takes the original category, and keeps the refund month', () => {
    const date = later('2026-12-15');
    const s = apply(start(), record(unlinked(0x20, 10000, date)));
    const entries = s.entries.length;
    const { state, outcome } = ok(s, link(), ids);
    expect(outcome.entries).toEqual([]);
    expect(state.entries).toHaveLength(entries);
    expect(balance(state)).toBe(balance(s));
    expect(refund(state, 0x20)).toMatchObject({
      originalTransactionId: uuid(JACKET),
      categoryId: null,
      occurredLocalDate: '2026-12-15',
      version: 1,
    });
  });

  it('the cap applies at that moment', () => {
    const s = apply(start(), record(unlinked(0x20, 30001)));
    expect(problem(s, link())).toBe('refund:overCap');
  });

  it('is rejected before the original, across flags, and without a second amount', () => {
    const early = apply(start(), record(unlinked(0x20, 100, later('2026-10-01'))));
    expect(problem(early, link())).toBe('refund:beforeOriginal');
    const flags = apply(start({ inReports: false }), record(unlinked(0x20, 100)));
    expect(problem(flags, link())).toBe('refund:flagsDiffer');
    const usd = apply(start(), record(unlinked(0x20, 100, { walletId: uuid(USD) })));
    expect(problem(usd, link())).toBe('refund:amountOrRateNeeded');
    expect(refund(apply(usd, link({ appliedAmountMinor: 375 })), 0x20).appliedAmountMinor).toBe(
      375,
    );
  });

  it('a linked refund cannot be linked again', () => {
    const s = apply(start(), record(input(0x20, 100)));
    expect(problem(s, link())).toBe('refund:alreadyLinked');
  });
});

describe('revising and voiding a refund (ADR-025)', () => {
  const revise = (i: RefundInput, version = 0) =>
    command('refund.revise', i, { expectedVersion: version });

  it('revise reverses and re-posts; the cap ignores the refund being revised', () => {
    let s = apply(start(), record(input(0x20, 30000)));
    s = apply(s, revise(input(0x20, 29000)));
    expect(balance(s)).toBe(99000);
    expect(refund(s, 0x20)).toMatchObject({ amountMinor: 29000, version: 1 });
    expect(s.entries.filter((e) => e.sourceId === uuid(0x20)).map((e) => e.entryType)).toEqual([
      'REFUND',
      'REVERSAL',
      'REFUND',
    ]);
    expect(problem(s, revise(input(0x20, 30001), 1))).toBe('refund:overCap');
  });

  it('checks the version, the currency and the link', () => {
    const s = apply(start(), record(input(0x20, 100)));
    expect(problem(s, revise(input(0x20, 200), 5))).toContain('expected version');
    const usd = input(0x20, 100, { walletId: uuid(USD), appliedAmountMinor: 100 });
    expect(problem(s, revise(usd))).toContain('cannot change currency');
    const moved = input(0x20, 100, { originalTransactionId: null, categoryId: FOOD });
    expect(problem(s, revise(moved))).toBe('refund:linkChanged');
  });

  it('INV-D22: voiding restores the balance and can happen in an archived wallet', () => {
    const before = start();
    let s = apply(before, record(input(0x20, 10000)));
    s = {
      ...s,
      wallets: new Map(s.wallets).set(uuid(SAR), wallet(SAR, 'SAR', true)),
    };
    s = apply(s, command('refund.void', { refundId: uuid(0x20) }, { expectedVersion: 0 }));
    expect(balance(s)).toBe(balance(before));
    expect(refund(s, 0x20).status).toBe('void');
    expect(refundLines([refund(s, 0x20)], s.transactions)).toEqual([]);
    expect(
      problem(s, command('refund.void', { refundId: uuid(0x20) }, { expectedVersion: 1 })),
    ).toContain('void');
  });
});

describe('protecting the original (ADR-025)', () => {
  const revise = (extra = {}, version = 0) =>
    command(
      'transaction.revise',
      {
        transactionId: uuid(JACKET),
        kind: 'expense',
        walletId: uuid(SAR),
        categoryId: FOOD,
        amountMinor: 30000,
        note: null,
        priority: null,
        affectsBalance: true,
        inReports: true,
        ...WHEN,
        ...extra,
      },
      { expectedVersion: version },
    );
  const refunded = () => apply(start(), record(input(0x20, 10000)));

  it('cannot be voided, change kind or flags, or fall below the refunded total', () => {
    const s = refunded();
    const voiding = command(
      'transaction.void',
      { transactionId: uuid(JACKET) },
      { expectedVersion: 0 },
    );
    for (const c of [
      voiding,
      revise({ kind: 'income', priority: null }),
      revise({ affectsBalance: false }),
      revise({ inReports: false }),
      revise({ amountMinor: 9999 }),
      revise(later('2026-11-02')),
    ]) {
      expect(problem(s, c)).toBe('refund:originalProtected');
    }
  });

  it('its amount can fall to the refunded total, and its category and note stay free', () => {
    const s = refunded();
    expect(
      apply(s, revise({ amountMinor: 10000 })).transactions.get(uuid(JACKET))?.amountMinor,
    ).toBe(10000);
    const annotated = apply(
      s,
      command(
        'transaction.annotate',
        { transactionId: uuid(JACKET), categoryId: uuid(0xc2), note: 'x', priority: null },
        { expectedVersion: 0 },
      ),
    );
    expect(refundLines([refund(annotated, 0x20)], annotated.transactions)[0]?.categoryId).toBe(
      uuid(0xc2),
    );
  });

  it('can be voided again after its refunds are voided', () => {
    let s = refunded();
    s = apply(s, command('refund.void', { refundId: uuid(0x20) }, { expectedVersion: 0 }));
    s = apply(
      s,
      command('transaction.void', { transactionId: uuid(JACKET) }, { expectedVersion: 0 }),
    );
    expect(balance(s)).toBe(100000);
  });
});

describe('transfer fees (ADR-025)', () => {
  const FEE = 0x51;
  const transfer = (extra = {}) =>
    transferPayload(0x50, SAR, 4, 10000, 10000, {
      fee: { transactionId: uuid(FEE), amountMinor: 500, categoryId: FOOD },
      ...extra,
    });
  const withFee = () => {
    const wallets = [wallet(SAR, 'SAR'), wallet(4, 'SAR')];
    let s = apply(emptyLedger(wallets), opening(SAR, 100000));
    s = apply(s, command('transfer.record', transfer()));
    return s;
  };
  const feeRefund = (amount: number) =>
    record(input(0x20, amount, { originalTransactionId: uuid(FEE) }));
  const voiding = () =>
    command('transfer.void', { transferId: uuid(0x50) }, { expectedVersion: 0 });
  const revising = (extra = {}) =>
    command('transfer.revise', transfer(extra), { expectedVersion: 0 });

  it('a fee can be refunded within its amount', () => {
    expect(problem(withFee(), feeRefund(501))).toBe('refund:overCap');
    const s = apply(withFee(), feeRefund(200));
    expect(balance(s)).toBe(100000 - 10000 - 500 + 200);
  });

  it('the transfer cannot be voided plainly while a fee refund is active', () => {
    const s = apply(withFee(), feeRefund(200));
    expect(problem(s, voiding())).toBe('refund:hasFeeRefunds');
  });

  it('the fee cannot fall below the refunded total or be removed', () => {
    const s = apply(withFee(), feeRefund(200));
    const low = { fee: { transactionId: uuid(FEE), amountMinor: 199, categoryId: FOOD } };
    expect(problem(s, revising(low))).toBe('refund:originalProtected');
    expect(problem(s, revising({ fee: null }))).toBe('refund:originalProtected');
    expect(problem(s, revising(later('2026-11-05')))).toBe('refund:originalProtected');
    const enough = { fee: { transactionId: uuid(FEE), amountMinor: 200, categoryId: FOOD } };
    expect(s.transfers.get(uuid(0x50))?.version).toBe(0);
    expect(apply(s, revising(enough)).transactions.get(uuid(FEE))?.amountMinor).toBe(200);
  });

  it('transfer.voidWithFeeRefunds voids all of it atomically; a retry posts nothing', () => {
    let s = apply(withFee(), feeRefund(200));
    const c = command(
      'transfer.voidWithFeeRefunds',
      { transferId: uuid(0x50) },
      { expectedVersion: 0 },
    );
    const earlier = s.entries;
    s = apply(s, c);
    expect(balance(s)).toBe(100000);
    expect(balance(s, 4)).toBe(0);
    expect(refund(s, 0x20).status).toBe('void');
    expect(s.transfers.get(uuid(0x50))?.status).toBe('void');
    expect(s.transactions.get(uuid(FEE))?.status).toBe('void');
    // Every earlier record stays: reversals on top of the ledger, nothing changed or removed.
    expect(s.entries.slice(0, earlier.length)).toEqual(earlier);
    const before = earlier.length;
    expect(s.entries.slice(before).every((e) => e.entryType === 'REVERSAL')).toBe(true);
    const again = applyLedgerCommand(s, c, ids);
    expect(again.replayed).toBe(true);
  });
});

describe('reports and budgets (ADR-025)', () => {
  const FOOD_CAT = {
    id: FOOD,
    ownerId: OWNER,
    createdAt: WHEN.occurredAt,
    updatedAt: WHEN.occurredAt,
    schemaVersion: 2,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
    name: 'Food',
    kind: 'expense' as const,
    parentId: null,
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
    seedKey: null,
  };
  const NOV = { from: '2026-11-01', to: '2026-11-30' };
  const DEC = { from: '2026-12-01', to: '2026-12-31' };
  const budget = {
    id: uuid(0xb0),
    ownerId: OWNER,
    createdAt: WHEN.occurredAt,
    updatedAt: WHEN.occurredAt,
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
    name: 'Food',
    categoryIds: [FOOD],
    limitMinor: 50000,
    currency: 'SAR' as const,
    period: 'month' as const,
    archivedAt: null,
  };
  const views = (s: LedgerState, period: typeof NOV) => {
    const lines = refundLines([...s.refunds.values()], s.transactions);
    const transactions = [...s.transactions.values()];
    return {
      dash: dashboardSummary({
        currency: 'SAR',
        period,
        wallets: [...s.wallets.values()],
        dayTotals: walletDayTotalsOf(s.entries),
        transactions,
        categories: [FOOD_CAT],
        refunds: lines,
      }),
      stats: statistics({
        currency: 'SAR',
        period,
        transactions,
        categories: [FOOD_CAT],
        walletIds: [],
        categoryIds: [],
        firstDate: '2026-11-01',
        today: '2026-12-31',
        unit: 'month',
        refunds: lines,
      }),
      budget: budgetOverview([budget], transactions, [FOOD_CAT], period, undefined, lines),
    };
  };

  it('INV-D19, INV-D21: gross − refunds = net, income unchanged, on every view', () => {
    let s = start();
    s = apply(s, expense(0x30, SAR, 7000, { kind: 'income' }));
    s = apply(s, record(input(0x20, 10000)));
    const { dash, stats, budget: b } = views(s, NOV);
    for (const v of [dash, stats]) {
      expect(v.grossExpenseMinor).toBe(30000);
      expect(v.refundsMinor).toBe(10000);
      expect(v.expenseMinor).toBe(20000);
      expect(v.incomeMinor).toBe(7000);
      expect(v.grossExpenseMinor - v.refundsMinor).toBe(v.expenseMinor);
    }
    expect(stats.netMinor).toBe(-13000);
    expect(dash.expenseCategories[0]?.totalMinor).toBe(20000);
    expect(stats.expense[0]?.totalMinor).toBe(20000);
    expect(stats.buckets[0]?.expenseMinor).toBe(20000);
    expect(b.usages[0]).toMatchObject({ spentMinor: 20000, remainingMinor: 30000 });
    expect(b.totals[0]?.spentMinor).toBe(20000);
  });

  it('counts in the month it is dated, not the original month, and may go negative', () => {
    const s = apply(start(), record(input(0x20, 10000, later('2026-12-15'))));
    const nov = views(s, NOV);
    expect(nov.stats.expenseMinor).toBe(30000);
    expect(nov.budget.usages[0]?.spentMinor).toBe(30000);
    const dec = views(s, DEC);
    expect(dec.stats).toMatchObject({
      grossExpenseMinor: 0,
      refundsMinor: 10000,
      expenseMinor: -10000,
    });
    expect(dec.dash.expenseMinor).toBe(-10000);
    expect(dec.dash.expenseCategories[0]?.totalMinor).toBe(-10000);
    const usage = dec.budget.usages[0];
    expect(usage).toMatchObject({
      spentMinor: -10000,
      remainingMinor: 60000,
      utilizationBp: 0,
      status: 'onTrack',
    });
    expect(utilizationOf(-1, 100)).toBe(0);
  });

  it('INV-D22: voiding restores every figure', () => {
    const base = start();
    let s = apply(base, record(input(0x20, 10000)));
    s = apply(s, command('refund.void', { refundId: uuid(0x20) }, { expectedVersion: 0 }));
    const a = views(base, NOV);
    const b = views(s, NOV);
    expect(b.dash.expenseMinor).toBe(a.dash.expenseMinor);
    expect(b.stats.expense).toEqual(a.stats.expense);
    expect(b.budget.usages[0]?.spentMinor).toBe(a.budget.usages[0]?.spentMinor);
    expect(b.dash.closingMinor).toBe(a.dash.closingMinor);
  });

  it('an excluded refund follows the reporting rule', () => {
    const s = apply(start({ inReports: false }), record(input(0x20, 10000)));
    const r = refund(s, 0x20);
    expect(refundCountsInReports(r, { includeBalanceExcluded: true })).toBe(false);
    expect(refundLines([r], s.transactions)).toEqual([]);
    const off = apply(start({ affectsBalance: false }), record(input(0x21, 10000)));
    const excluded = refund(off, 0x21);
    expect(refundCountsInReports(excluded, { includeBalanceExcluded: true })).toBe(true);
    expect(refundCountsInReports(excluded, { includeBalanceExcluded: false })).toBe(false);
  });

  it('a roll-up keeps income out of it', () => {
    const s = apply(start(), record(input(0x20, 10000)));
    const lines = refundLines([...s.refunds.values()], s.transactions);
    const income = rollUpByCategory(
      [...s.transactions.values()],
      [FOOD_CAT],
      'income',
      undefined,
      lines,
    );
    expect(income).toEqual([]);
  });
});

describe('refund.annotate (ADR-039, EP-084)', () => {
  const OTHER = uuid(0xc2);
  const annotate = (extra = {}, version = 0) =>
    command(
      'refund.annotate',
      { refundId: uuid(0x20), categoryId: null, note: null, ...extra },
      { expectedVersion: version },
    );

  it('a note edit posts nothing and raises the version', () => {
    const s = apply(start(), record(input(0x20, 10000)));
    const { state, outcome } = ok(s, annotate({ note: 'Returned at the till' }), ids);
    expect(outcome.entries).toEqual([]);
    expect(state.entries).toHaveLength(s.entries.length);
    expect(balance(state)).toBe(balance(s));
    expect(outcome.revisions ?? []).toEqual([]);
    expect(refund(state, 0x20)).toMatchObject({ note: 'Returned at the till', version: 1 });
  });

  it("changes an unlinked refund's category without posting", () => {
    const s = apply(start(), record(unlinked(0x20, 10000)));
    const { state, outcome } = ok(s, annotate({ categoryId: OTHER }), ids);
    expect(outcome.entries).toEqual([]);
    expect(refund(state, 0x20)).toMatchObject({ categoryId: OTHER, version: 1 });
  });

  it('a linked refund takes no category, and an unlinked one keeps one', () => {
    const linked = apply(start(), record(input(0x20, 100)));
    expect(problem(linked, annotate({ categoryId: OTHER }))).toBe('refund:categoryRules');
    const free = apply(start(), record(unlinked(0x20, 100)));
    expect(problem(free, annotate({ categoryId: null }))).toBe('refund:categoryRules');
  });

  it('no change commits nothing, the version is checked, and a void refund is refused', () => {
    const s = apply(start(), record(input(0x20, 100, { note: 'a' })));
    const same = ok(s, annotate({ note: 'a' }), ids);
    expect(refund(same.state, 0x20).version).toBe(0);
    expect(problem(s, annotate({ note: 'b' }, 3))).toContain('expected version');
    const voided = apply(
      s,
      command('refund.void', { refundId: uuid(0x20) }, { expectedVersion: 0 }),
    );
    expect(problem(voided, annotate({ note: 'b' }, 1))).toContain('void');
  });

  it('a retry with the same key replays and posts nothing more', () => {
    const s = apply(start(), record(input(0x20, 100)));
    const c = annotate({ note: 'once' });
    const first = ok(s, c, ids).state;
    const again = ok(first, c, ids);
    expect(again.state.entries).toHaveLength(first.entries.length);
    expect(refund(again.state, 0x20).version).toBe(1);
  });
});
