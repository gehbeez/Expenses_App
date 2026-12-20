import type {
  CurrencyCode,
  HistoryFilter,
  Refund,
  Transaction,
  Transfer,
} from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  compareNewestFirst,
  countsInReports,
  flowTotals,
  groupByDay,
  matchesHistoryFilter,
  normalizeSearchText,
  walletCashMinor,
  walletCashTotal,
  type FilterContext,
  type HistoryRecord,
} from '../src/index.ts';
import { DEVICE, ISSUED_AT, OWNER, uuid } from './ledgerFixtures.ts';

const CASH = uuid(1);
const BANK = uuid(2);
const GROCERIES = uuid(10);
const SALARY = uuid(11);
const LABELS: Record<string, string> = { [GROCERIES]: 'Groceries', [SALARY]: 'الراتب' };

const EXPONENTS: Partial<Record<CurrencyCode, number>> = { SAR: 2, USD: 2, JPY: 0, KWD: 3 };

const ctx: FilterContext = {
  exponentOf: (c) => EXPONENTS[c] ?? 2,
  categoryLabel: (id) => LABELS[id] ?? null,
};

const meta = (n: number) => ({
  id: uuid(0x1000 + n),
  ownerId: OWNER,
  createdAt: ISSUED_AT,
  updatedAt: ISSUED_AT,
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
});

function tx(
  n: number,
  over: Partial<Transaction> = {},
): { type: 'transaction'; transaction: Transaction } {
  const date = over.occurredLocalDate ?? '2026-11-01';
  return {
    type: 'transaction',
    transaction: {
      ...meta(n),
      occurredAt: `${date}T09:00:00.000Z`,
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: date,
      kind: 'expense',
      walletId: CASH,
      categoryId: GROCERIES,
      amountMinor: 1050,
      currency: 'SAR',
      note: null,
      priority: null,
      affectsBalance: true,
      inReports: true,
      status: 'posted',
      transferId: null,
      ...over,
    },
  };
}

function transfer(n: number, over: Partial<Transfer> = {}): HistoryRecord {
  return {
    type: 'transfer',
    transfer: {
      ...meta(n),
      occurredAt: '2026-11-01T10:00:00.000Z',
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: '2026-11-01',
      sourceWalletId: CASH,
      destinationWalletId: BANK,
      sourceAmountMinor: 20000,
      sourceCurrency: 'SAR',
      destinationAmountMinor: 20000,
      destinationCurrency: 'SAR',
      rate: null,
      note: 'Move to savings',
      status: 'posted',
      ...over,
    },
  };
}

const NO_FILTER: HistoryFilter = {
  text: '',
  from: null,
  to: null,
  minAmount: null,
  maxAmount: null,
  types: [],
  walletIds: [],
  categoryIds: [],
  priorities: [],
  currencies: [],
  personIds: [],
  tagIds: [],
  eventIds: [],
  merchantIds: [],
  assetIds: [],
  forPersonIds: [],
  forNotAttributed: false,
  cardIds: [],
  walletCash: null,
  debtRelated: false,
};
const filter = (f: Partial<HistoryFilter>): HistoryFilter => ({ ...NO_FILTER, ...f });
const match = (item: HistoryRecord, f: Partial<HistoryFilter>) =>
  matchesHistoryFilter(item, filter(f), ctx);

describe('matchesHistoryFilter (FR-006)', () => {
  it('matches everything with no filters, voided records included', () => {
    expect(match(tx(1), {})).toBe(true);
    expect(match(tx(2, { status: 'void' }), {})).toBe(true);
    expect(match(transfer(3), {})).toBe(true);
  });

  it('treats the date range as inclusive local dates', () => {
    const item = tx(1, { occurredLocalDate: '2026-11-05' });
    expect(match(item, { from: '2026-11-05', to: '2026-11-05' })).toBe(true);
    expect(match(item, { from: '2026-11-06' })).toBe(false);
    expect(match(item, { to: '2026-11-04' })).toBe(false);
  });

  it('uses the recorded local date, not the UTC instant', () => {
    // 22:30 UTC on 31 Oct is 1 Nov in Riyadh.
    const item = tx(1, { occurredAt: '2026-10-31T22:30:00.000Z', occurredLocalDate: '2026-11-01' });
    expect(match(item, { from: '2026-11-01', to: '2026-11-01' })).toBe(true);
    expect(match(item, { to: '2026-10-31' })).toBe(false);
  });

  it('ORs within a facet and ANDs between facets', () => {
    const food = tx(1);
    const pay = tx(2, { kind: 'income', categoryId: SALARY, walletId: BANK });
    expect(match(food, { types: ['expense', 'income'] })).toBe(true);
    expect(match(pay, { types: ['expense', 'income'] })).toBe(true);
    expect(match(food, { types: ['income'] })).toBe(false);
    expect(match(food, { types: ['expense'], walletIds: [BANK] })).toBe(false);
    expect(match(pay, { types: ['income'], walletIds: [CASH, BANK] })).toBe(true);
    expect(match(pay, { categoryIds: [GROCERIES] })).toBe(false);
  });

  it('matches a transfer by type and by either wallet, never by category or priority', () => {
    expect(match(transfer(1), { types: ['transfer'] })).toBe(true);
    expect(match(transfer(1), { types: ['expense'] })).toBe(false);
    expect(match(transfer(1), { walletIds: [BANK] })).toBe(true);
    expect(match(transfer(1), { walletIds: [uuid(3)] })).toBe(false);
    expect(match(transfer(1), { categoryIds: [GROCERIES] })).toBe(false);
    expect(match(transfer(1), { priorities: ['none'] })).toBe(false);
  });

  it('matches priorities on expenses only, "none" meaning no priority', () => {
    expect(match(tx(1, { priority: 'essential' }), { priorities: ['essential'] })).toBe(true);
    expect(match(tx(1, { priority: 'essential' }), { priorities: ['normal'] })).toBe(false);
    expect(match(tx(1), { priorities: ['none'] })).toBe(true);
    expect(match(tx(1, { kind: 'income' }), { priorities: ['none'] })).toBe(false);
  });

  it('compares amounts exactly in each entry’s own currency', () => {
    const sar = tx(1, { amountMinor: 1050 }); // 10.50 SAR
    expect(match(sar, { minAmount: '10.5' })).toBe(true);
    expect(match(sar, { minAmount: '10.51' })).toBe(false);
    expect(match(sar, { maxAmount: '10.50' })).toBe(true);
    expect(match(sar, { maxAmount: '10.499' })).toBe(false);
    const jpy = tx(2, { currency: 'JPY' as CurrencyCode, amountMinor: 1050 }); // 1050 JPY
    expect(match(jpy, { minAmount: '1000', maxAmount: '1050' })).toBe(true);
    const kwd = tx(3, { currency: 'KWD' as CurrencyCode, amountMinor: 1050 }); // 1.050 KWD
    expect(match(kwd, { minAmount: '1.05', maxAmount: '1.05' })).toBe(true);
    expect(match(transfer(4), { minAmount: '200', maxAmount: '200' })).toBe(true);
  });

  it('searches notes and category names, ignoring case and Arabic marks', () => {
    expect(match(tx(1, { note: 'Weekly SHOPPING' }), { text: 'shopping' })).toBe(true);
    expect(match(tx(1), { text: 'grocer' })).toBe(true);
    expect(match(tx(1), { text: 'rent' })).toBe(false);
    expect(match(tx(2, { kind: 'income', categoryId: SALARY }), { text: 'الرَّاتب' })).toBe(true);
    expect(match(tx(3, { note: 'إيجار الشقة' }), { text: 'ايجار' })).toBe(true);
    expect(match(transfer(4), { text: 'savings' })).toBe(true);
    expect(match(transfer(4), { text: 'groceries' })).toBe(false);
    expect(match(tx(5), { text: '   ' })).toBe(true);
  });
});

describe('normalizeSearchText', () => {
  it('drops direction marks and tatweel and collapses spaces', () => {
    expect(normalizeSearchText('‎  Big   Shop ')).toBe('big shop');
    expect(normalizeSearchText('مـطـعـم')).toBe('مطعم');
    expect(normalizeSearchText('مستشفى')).toBe('مستشفي');
  });
});

describe('totals (S03, ADR-002)', () => {
  it('adds income and expense per currency and skips transfers and voided entries', () => {
    const items = [
      tx(1, { amountMinor: 1000 }),
      tx(2, { amountMinor: 250 }),
      tx(3, { amountMinor: 999, status: 'void' }),
      tx(4, { kind: 'income', categoryId: SALARY, amountMinor: 50000 }),
      tx(5, { currency: 'USD' as CurrencyCode, amountMinor: 700 }),
      transfer(6),
    ];
    expect(flowTotals(items)).toEqual([
      {
        currency: 'SAR',
        incomeMinor: 50000,
        expenseMinor: 1250,
        refundsMinor: 0,
        incomeReturnsMinor: 0,
      },
      {
        currency: 'USD',
        incomeMinor: 0,
        expenseMinor: 700,
        refundsMinor: 0,
        incomeReturnsMinor: 0,
      },
    ]);
  });

  it('follows the reporting rule for balance-excluded and not-in-reports entries', () => {
    const excluded = tx(1, { affectsBalance: false }).transaction;
    expect(countsInReports(excluded, { includeBalanceExcluded: true })).toBe(true);
    expect(countsInReports(excluded, { includeBalanceExcluded: false })).toBe(false);
    const hidden = tx(2, { inReports: false }).transaction;
    expect(countsInReports(hidden, { includeBalanceExcluded: true })).toBe(false);
  });
});

describe('ordering and day groups', () => {
  it('orders newest first with ties broken by id', () => {
    const a = tx(1, { occurredAt: '2026-11-01T09:00:00.000Z' });
    const b = tx(2, { occurredAt: '2026-11-01T09:00:00.000Z' });
    const c = tx(3, { occurredAt: '2026-11-01T08:00:00.000Z' });
    expect([c, a, b].sort(compareNewestFirst)).toEqual([b, a, c]);
  });

  it('groups days newest first with one group per date', () => {
    const items = [
      tx(1, { occurredLocalDate: '2026-11-03', amountMinor: 100 }),
      tx(2, { occurredLocalDate: '2026-11-02', amountMinor: 200 }),
      // entered in another zone: sorts between, but shares the date of the first group
      tx(3, { occurredLocalDate: '2026-11-03', amountMinor: 300 }),
    ];
    const days = groupByDay(items);
    expect(days.map((d) => d.date)).toEqual(['2026-11-03', '2026-11-02']);
    expect(days[0]?.items).toHaveLength(2);
    expect(days[0]?.totals).toEqual([
      {
        currency: 'SAR',
        incomeMinor: 0,
        expenseMinor: 400,
        refundsMinor: 0,
        incomeReturnsMinor: 0,
      },
    ]);
  });
});

describe('currency facet (EP-052)', () => {
  it('matches a record by its currency, and a transfer by either side', () => {
    const sar = tx(0x901);
    const usd = tx(0x902, { currency: 'USD' });
    const cross = transfer(0x903, { sourceCurrency: 'SAR', destinationCurrency: 'USD' });
    expect(match(sar, { currencies: ['SAR'] })).toBe(true);
    expect(match(usd, { currencies: ['SAR'] })).toBe(false);
    expect(match(usd, { currencies: ['SAR', 'USD'] })).toBe(true);
    expect(match(cross, { currencies: ['USD'] })).toBe(true);
    expect(match(cross, { currencies: ['EUR'] })).toBe(false);
    // An empty facet does not filter.
    expect(match(usd, { currencies: [] })).toBe(true);
  });
});

describe('walletCash (EP-041, S07 card cycle; owner 2026-12-13)', () => {
  const CARD = uuid(3);
  const refundTo = (n: number, over: Partial<Refund> = {}): HistoryRecord => ({
    type: 'refund',
    refund: {
      ...meta(n),
      occurredAt: '2026-11-02T09:00:00.000Z',
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: '2026-11-02',
      walletId: CARD,
      amountMinor: 700,
      currency: 'SAR',
      appliedAmountMinor: 700,
      appliedCurrency: 'SAR',
      rate: null,
      rateDate: null,
      originalTransactionId: null,
      categoryId: GROCERIES,
      note: null,
      affectsBalance: true,
      inReports: true,
      status: 'posted',
      ...over,
    },
    categoryId: GROCERIES,
    priority: null,
  });
  const records: Record<string, HistoryRecord> = {
    purchase: tx(1, { walletId: CARD, amountMinor: 30000 }),
    fee: tx(2, { walletId: CARD, amountMinor: 500, transferId: uuid(0x2000) }),
    voidedPurchase: tx(3, { walletId: CARD, amountMinor: 999, status: 'void' }),
    excludedPurchase: tx(4, { walletId: CARD, amountMinor: 888, affectsBalance: false }),
    otherWallet: tx(5, { walletId: CASH, amountMinor: 777 }),
    cashback: tx(6, { walletId: CARD, kind: 'income', categoryId: SALARY, amountMinor: 300 }),
    repayment: transfer(7, {
      sourceWalletId: BANK,
      destinationWalletId: CARD,
      sourceAmountMinor: 20000,
      destinationAmountMinor: 20000,
    }),
    cashAdvance: transfer(8, { sourceWalletId: CARD, destinationWalletId: CASH }),
    voidedRepayment: transfer(9, {
      sourceWalletId: BANK,
      destinationWalletId: CARD,
      status: 'void',
    }),
    refund: refundTo(10),
    refundOffDebt: refundTo(11, { affectsBalance: false }),
  };
  const filter = (over: Partial<HistoryFilter>): HistoryFilter => ({
    ...NO_FILTER_FOR_CASH,
    walletIds: [CARD],
    ...over,
  });
  const NO_FILTER_FOR_CASH: HistoryFilter = {
    text: '',
    from: null,
    to: null,
    minAmount: null,
    maxAmount: null,
    types: [],
    walletIds: [],
    categoryIds: [],
    priorities: [],
    currencies: [],
    personIds: [],
    tagIds: [],
    eventIds: [],
    merchantIds: [],
    assetIds: [],
    forPersonIds: [],
    forNotAttributed: false,
    cardIds: [],
    walletCash: null,
    debtRelated: false,
  };
  const listed = (f: HistoryFilter) =>
    Object.entries(records)
      .filter(([, r]) => matchesHistoryFilter(r, f, ctx))
      .map(([name]) => name);

  it('spent lists purchases and charges paid with the card, and adds up to them', () => {
    const f = filter({ types: ['expense'], walletCash: 'out' });
    expect(listed(f)).toEqual(['purchase', 'fee']);
    const rows = Object.values(records).filter((r) => matchesHistoryFilter(r, f, ctx));
    expect(walletCashTotal(rows, 'out', [CARD])).toBe(30500);
  });

  it('payments list transfers into the card and credits, never a transfer out of it', () => {
    const f = filter({ types: ['transfer', 'income'], walletCash: 'in' });
    expect(listed(f)).toEqual(['cashback', 'repayment']);
    const rows = Object.values(records).filter((r) => matchesHistoryFilter(r, f, ctx));
    expect(walletCashTotal(rows, 'in', [CARD])).toBe(20300);
  });

  it('refunds list cash refunds into the card, not a refund taken off what is owed', () => {
    const f = filter({ types: ['refund'], walletCash: 'in' });
    expect(listed(f)).toEqual(['refund']);
  });

  it('without the facet, the wallet filter still lists both sides and voided rows', () => {
    expect(listed(filter({ types: ['transfer'] }))).toEqual([
      'repayment',
      'cashAdvance',
      'voidedRepayment',
    ]);
  });

  it('a transfer counts on the side the wallet is on, in that side’s amount', () => {
    const across = transfer(12, {
      sourceWalletId: BANK,
      destinationWalletId: CARD,
      sourceAmountMinor: 5000,
      sourceCurrency: 'USD',
      destinationAmountMinor: 18750,
    });
    expect(walletCashMinor(across, 'in', [CARD])).toBe(18750);
    expect(walletCashMinor(across, 'out', [CARD])).toBeNull();
    expect(walletCashMinor(across, 'out', [BANK])).toBe(5000);
  });

  it('counts each record once', () => {
    const r = records.purchase as HistoryRecord;
    expect(walletCashTotal([r, r], 'out', [CARD])).toBe(30000);
  });
});
