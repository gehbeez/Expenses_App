// EP-039 (ADR-045): tag names and ids, event figures and the tag and event filter facets.
import type { HistoryFilter, Refund, Transaction } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  cleanTagName,
  eventCovers,
  eventSummary,
  matchesHistoryFilter,
  normalizeTagName,
  tagId,
  type FilterContext,
  type HistoryRecord,
} from '../src/index.ts';
import { DEVICE, ISSUED_AT, OWNER, uuid } from './ledgerFixtures.ts';

const FOOD = uuid(0x601);
const HOTEL = uuid(0x602);
const TAXI = uuid(0x603);
const SALARY = uuid(0x604);

const meta = (id: string) => ({
  id,
  ownerId: OWNER,
  createdAt: ISSUED_AT,
  updatedAt: ISSUED_AT,
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: DEVICE,
});
const tx = (n: number, over: Partial<Transaction> = {}): Transaction => ({
  ...meta(uuid(0x800 + n)),
  occurredAt: '2026-11-10T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-10',
  kind: 'expense',
  walletId: uuid(1),
  categoryId: FOOD,
  amountMinor: 1000,
  currency: 'SAR',
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  transferId: null,
  ...over,
});
const refund = (n: number, original: Transaction | null, over: Partial<Refund> = {}): Refund => ({
  ...meta(uuid(0xa00 + n)),
  schemaVersion: 1,
  occurredAt: '2026-12-02T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-12-02',
  walletId: uuid(1),
  originalTransactionId: original?.id ?? null,
  categoryId: original ? null : FOOD,
  amountMinor: 300,
  currency: original?.currency ?? 'SAR',
  appliedAmountMinor: 300,
  appliedCurrency: original?.currency ?? 'SAR',
  rate: null,
  rateDate: null,
  note: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  ...over,
});

describe('tag names (ADR-045, D4)', () => {
  it('compares names ignoring case, spacing and compatibility forms', () => {
    expect(normalizeTagName('  Summer   Trip ')).toBe('summer trip');
    expect(normalizeTagName('TRAVEL')).toBe(normalizeTagName('travel'));
    // Full-width letters fold to ASCII under NFKC.
    expect(normalizeTagName('ＴＲＡＶＥＬ')).toBe('travel');
    // Arabic has no case: spacing folds, the letters stay.
    expect(normalizeTagName(' سفر   العائلة ')).toBe('سفر العائلة');
    // Arabic presentation forms fold to the ordinary letters.
    expect(normalizeTagName('ﻣﺴﺎﺎ')).toBe(normalizeTagName('مساا'));
  });

  it('keeps the name as typed, trimmed and with single spaces', () => {
    expect(cleanTagName('  Summer   Trip ')).toBe('Summer Trip');
    expect(cleanTagName('سفر\tالعائلة')).toBe('سفر العائلة');
  });

  it('derives the same id for the same name on any device, and a different one per profile', () => {
    expect(tagId(OWNER, 'Travel')).toBe(tagId(OWNER, ' travel '));
    expect(tagId(OWNER, 'سفر')).toBe(tagId(OWNER, 'سفر'));
    expect(tagId(OWNER, 'Travel')).not.toBe(tagId(OWNER, 'Travels'));
    expect(tagId(OWNER, 'Travel')).not.toBe(tagId(uuid(0xa1), 'Travel'));
    expect(tagId(OWNER, 'Travel')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab]/);
  });
});

describe('eventSummary (ADR-045, D6)', () => {
  it('nets refunds, keeps gross and refunds apart, and works out budget use', () => {
    const hotel = tx(1, { categoryId: HOTEL, amountMinor: 50000 });
    const taxi = tx(2, { categoryId: TAXI, amountMinor: 8000 });
    const pay = tx(3, { kind: 'income', categoryId: SALARY, amountMinor: 2000 });
    // A refund in a later month still nets against the event.
    const back = refund(1, hotel, { amountMinor: 10000, appliedAmountMinor: 10000 });
    const summary = eventSummary({
      transactions: [hotel, taxi, pay],
      refunds: [back],
      budget: { limitMinor: 60000, currency: 'SAR' },
    });
    expect(summary.transactionCount).toBe(3);
    expect(summary.currencies).toEqual([
      {
        currency: 'SAR',
        grossMinor: 58000,
        refundsMinor: 10000,
        netMinor: 48000,
        incomeMinor: 2000,
        byCategory: [
          { categoryId: HOTEL, netMinor: 40000 },
          { categoryId: TAXI, netMinor: 8000 },
        ],
      },
    ]);
    expect(summary.budget).toEqual({
      currency: 'SAR',
      limitMinor: 60000,
      spentMinor: 48000,
      leftMinor: 12000,
      utilizationBp: 8000,
    });
  });

  it('counts a split expense by its lines and a transaction once, however often it is given', () => {
    const split = tx(1, {
      schemaVersion: 3,
      categoryId: null,
      amountMinor: 4200,
      allocations: [
        { categoryId: HOTEL, amountMinor: 3000, note: null },
        { categoryId: FOOD, amountMinor: 1200, note: null },
      ],
    });
    // A transaction with three tags reaches a report once per link; it counts once.
    const summary = eventSummary({
      transactions: [split, split, split],
      refunds: [],
      budget: null,
    });
    expect(summary.transactionCount).toBe(1);
    expect(summary.currencies[0]?.grossMinor).toBe(4200);
    expect(summary.currencies[0]?.byCategory).toEqual([
      { categoryId: HOTEL, netMinor: 3000 },
      { categoryId: FOOD, netMinor: 1200 },
    ]);
    expect(summary.budget).toBeNull();
  });

  it('keeps other currencies apart and compares the budget with its own currency only', () => {
    const sar = tx(1, { amountMinor: 1000 });
    const usd = tx(2, { amountMinor: 999999, currency: 'USD', walletId: uuid(2) });
    const eur = tx(3, { amountMinor: 5, currency: 'EUR', walletId: uuid(3) });
    const summary = eventSummary({
      transactions: [eur, usd, sar],
      refunds: [],
      budget: { limitMinor: 2000, currency: 'USD' },
    });
    expect(summary.currencies.map((c) => [c.currency, c.netMinor])).toEqual([
      ['USD', 999999],
      ['EUR', 5],
      ['SAR', 1000],
    ]);
    expect(summary.budget?.spentMinor).toBe(999999);
    expect(summary.budget?.leftMinor).toBe(2000 - 999999);
    // A budget in a currency the event has no spending in shows nothing spent.
    const none = eventSummary({
      transactions: [sar],
      refunds: [],
      budget: { limitMinor: 2000, currency: 'KWD' },
    });
    expect(none.budget).toMatchObject({ spentMinor: 0, utilizationBp: 0, leftMinor: 2000 });
  });

  it('stops budget use at 0% when refunds exceed spending, and shows the net below zero', () => {
    const small = tx(1, { amountMinor: 1000 });
    const big = refund(1, small, { amountMinor: 1000, appliedAmountMinor: 1000 });
    const other = tx(2, { amountMinor: 500, status: 'void' });
    const summary = eventSummary({
      transactions: [small, other],
      refunds: [big, refund(2, small, { amountMinor: 200, appliedAmountMinor: 200 })],
      budget: { limitMinor: 5000, currency: 'SAR' },
    });
    expect(summary.currencies[0]).toMatchObject({
      grossMinor: 1000,
      refundsMinor: 1200,
      netMinor: -200,
    });
    expect(summary.budget).toMatchObject({ spentMinor: -200, utilizationBp: 0, leftMinor: 5200 });
    // The voided expense does not count.
    expect(summary.transactionCount).toBe(1);
  });

  it('leaves out an unlinked refund, a refund of another expense and a voided refund', () => {
    const mine = tx(1);
    const notMine = tx(2);
    const summary = eventSummary({
      transactions: [mine],
      refunds: [refund(1, null), refund(2, notMine), refund(3, mine, { status: 'void' })],
      budget: null,
    });
    expect(summary.currencies[0]?.refundsMinor).toBe(0);
  });

  it('applies the reporting rule for entries excluded from the balance (ADR-002)', () => {
    const excluded = tx(1, { affectsBalance: false });
    const hidden = tx(2, { inReports: false });
    expect(
      eventSummary({ transactions: [excluded, hidden], refunds: [], budget: null }),
    ).toMatchObject({
      transactionCount: 1,
    });
    expect(
      eventSummary({
        transactions: [excluded],
        refunds: [],
        budget: null,
        options: { includeBalanceExcluded: false },
      }).transactionCount,
    ).toBe(0);
  });
});

describe('eventCovers (D11)', () => {
  it('covers its dates inclusively, and every day from its start when it has no end', () => {
    const trip = { startDate: '2026-12-10', endDate: '2026-12-14' };
    expect(eventCovers(trip, '2026-12-09')).toBe(false);
    expect(eventCovers(trip, '2026-12-10')).toBe(true);
    expect(eventCovers(trip, '2026-12-14')).toBe(true);
    expect(eventCovers(trip, '2026-12-15')).toBe(false);
    expect(eventCovers({ startDate: '2026-12-10', endDate: null }, '2027-03-01')).toBe(true);
  });
});

describe('tag and event facets (S19, ADR-045)', () => {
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
  const tagged = tx(1);
  const plain = tx(2);
  const ctx: FilterContext = {
    exponentOf: () => 2,
    categoryLabel: () => null,
    tagTransactions: new Set([tagged.id]),
    eventTransactions: new Set([tagged.id]),
  };
  const items: Record<string, HistoryRecord> = {
    tagged: { type: 'transaction', transaction: tagged },
    plain: { type: 'transaction', transaction: plain },
    linkedRefund: {
      type: 'refund',
      refund: refund(1, tagged),
      categoryId: FOOD,
      priority: null,
    },
    unlinkedRefund: {
      type: 'refund',
      refund: refund(2, null),
      categoryId: FOOD,
      priority: null,
    },
  };
  const matching = (f: Partial<HistoryFilter>) =>
    Object.entries(items)
      .filter(([, item]) => matchesHistoryFilter(item, { ...NO_FILTER, ...f }, ctx))
      .map(([name]) => name);

  it('matches tagged records and refunds that follow their original', () => {
    expect(matching({ tagIds: [uuid(0xb01)] })).toEqual(['tagged', 'linkedRefund']);
    expect(matching({ eventIds: [uuid(0xb02)] })).toEqual(['tagged', 'linkedRefund']);
    expect(matching({})).toEqual(['tagged', 'plain', 'linkedRefund', 'unlinkedRefund']);
  });

  it('matches nothing when the context lists no linked records', () => {
    const empty = { ...NO_FILTER, tagIds: [uuid(0xb01)] };
    expect(
      matchesHistoryFilter(items.tagged as HistoryRecord, empty, {
        exponentOf: () => 2,
        categoryLabel: () => null,
      }),
    ).toBe(false);
  });
});
