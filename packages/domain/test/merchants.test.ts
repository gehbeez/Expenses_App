import type { Refund, Transaction } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  compareUnitPrices,
  merchantId,
  merchantSpending,
  normalizeMerchantName,
  priceGroups,
  productId,
  roundUnitPrice,
  unitGroup,
  unitPrice,
  type PricePoint,
} from '../src/index.ts';

const owner = '01900000-0000-7000-8000-000000000001';
const other = '01900000-0000-7000-8000-000000000002';

describe('merchant and product ids (ADR-053)', () => {
  it('derives the same merchant id for names differing only in case and spaces', () => {
    expect(normalizeMerchantName('  Al  Danube ')).toBe('aldanube');
    expect(merchantId(owner, 'Al Danube')).toBe(merchantId(owner, 'AL DANUBE'));
    expect(merchantId(owner, 'Al Danube')).toBe(merchantId(owner, 'AlDanube'));
    expect(merchantId(owner, 'Al Danube')).not.toBe(merchantId(other, 'Al Danube'));
    expect(merchantId(owner, 'Al Danube')).not.toBe(merchantId(owner, 'Danube'));
  });

  it('folds Arabic compatibility forms', () => {
    expect(merchantId(owner, 'ﻛﺎرﻓﻮر')).toBe(merchantId(owner, 'كارفور'));
  });

  it('derives a product id from its name and brand', () => {
    expect(productId(owner, 'Milk', 'Almarai')).toBe(productId(owner, ' milk ', 'ALMARAI'));
    expect(productId(owner, 'Milk', 'Almarai')).not.toBe(productId(owner, 'Milk', null));
    expect(productId(owner, 'Milk', null)).toBe(productId(owner, 'Milk', ''));
  });
});

describe('units (ADR-053)', () => {
  it('groups known units by measure and others by the unit typed', () => {
    expect(unitGroup('kg')).toBe('mass');
    expect(unitGroup('G')).toBe('mass');
    expect(unitGroup('L')).toBe('volume');
    expect(unitGroup('pcs')).toBe('count');
    expect(unitGroup('Box')).toBe('unit:box');
    expect(unitGroup('box ')).toBe('unit:box');
    expect(unitGroup(null)).toBe('unit:');
  });

  it('compares a price per kg exactly across g and kg', () => {
    // 500 g for 6.00 and 1 kg for 12.00 are the same price per kg.
    const half = unitPrice(600, '500', 'g');
    const kilo = unitPrice(1200, '1', 'kg');
    expect(compareUnitPrices(half, kilo)).toBe(0);
    expect(roundUnitPrice(half)).toBe(1200);
    expect(compareUnitPrices(unitPrice(1199, '1', 'kg'), kilo)).toBe(-1);
  });

  it('rounds half away from zero for display only', () => {
    // 10.00 for 3 pieces is 3.333… per piece; 0.05 for 2 is 0.025, shown as 0.03.
    expect(roundUnitPrice(unitPrice(1000, '3', 'piece'))).toBe(333);
    expect(roundUnitPrice(unitPrice(5, '2', 'piece'))).toBe(3);
    expect(roundUnitPrice(unitPrice(250, '0.75', 'l'))).toBe(333);
  });

  it('keeps 3 decimal quantities exact', () => {
    expect(compareUnitPrices(unitPrice(1, '0.001', 'kg'), unitPrice(1000, '1', 'kg'))).toBe(0);
  });
});

const point = (over: Partial<PricePoint>): PricePoint => ({
  receiptId: '01900000-0000-7000-8000-0000000000a1',
  date: '2026-12-01',
  merchantId: null,
  merchantName: null,
  currency: 'SAR',
  quantity: '1',
  unit: 'kg',
  totalMinor: 1000,
  ...over,
});

describe('price groups (ADR-053)', () => {
  it('keeps currencies and measures apart, never converted', () => {
    const groups = priceGroups([
      point({ receiptId: 'a1', currency: 'SAR' }),
      point({ receiptId: 'a2', currency: 'USD', totalMinor: 300 }),
      point({ receiptId: 'a3', unit: 'l' }),
      point({ receiptId: 'a4', unit: 'box' }),
    ]);
    expect(groups.map((g) => `${g.currency}|${g.group}`)).toEqual([
      'SAR|mass',
      'SAR|unit:box',
      'SAR|volume',
      'USD|mass',
    ]);
  });

  it('finds the lowest, the latest and the change since the purchase before', () => {
    const [g] = priceGroups([
      point({ receiptId: 'b3', date: '2026-12-10', quantity: '0.5', totalMinor: 700 }),
      point({ receiptId: 'b1', date: '2026-11-01', quantity: '2', totalMinor: 1800 }),
      point({ receiptId: 'b2', date: '2026-11-20', quantity: '500', unit: 'g', totalMinor: 600 }),
    ]);
    expect(g?.displayUnit).toBe('kg');
    expect(g?.points.map((p) => p.perUnitMinor)).toEqual([900, 1200, 1400]);
    expect(g?.lowest.receiptId).toBe('b1');
    expect(g?.latest.receiptId).toBe('b3');
    expect(g?.changeMinor).toBe(200);
  });

  it('has no change with one purchase and skips a zero quantity', () => {
    const groups = priceGroups([point({}), point({ receiptId: 'z', quantity: '0' })]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.points).toHaveLength(1);
    expect(groups[0]?.changeMinor).toBeNull();
  });

  it('compares the lowest exactly where rounding ties', () => {
    // 3.333… and 3.33 per piece round alike; the exact lower one wins.
    const [g] = priceGroups([
      point({ receiptId: 'c1', unit: 'piece', quantity: '3', totalMinor: 1000 }),
      point({ receiptId: 'c2', unit: 'piece', quantity: '1', totalMinor: 333, date: '2026-12-02' }),
    ]);
    expect(g?.lowest.receiptId).toBe('c2');
    expect(g?.changeMinor).toBe(0);
  });
});

describe('merchant spending (ADR-053)', () => {
  const tx = (over: Partial<Transaction>): Transaction =>
    ({
      id: 't1',
      kind: 'expense',
      status: 'posted',
      inReports: true,
      affectsBalance: true,
      currency: 'SAR',
      amountMinor: 1000,
      categoryId: 'c1',
      priority: null,
      occurredLocalDate: '2026-11-10',
      ...over,
    }) as Transaction;
  const refund = (over: Partial<Refund>): Refund =>
    ({
      id: 'r1',
      status: 'posted',
      deletedAt: null,
      inReports: true,
      affectsBalance: true,
      walletId: 'w1',
      originalTransactionId: 't1',
      categoryId: null,
      appliedCurrency: 'SAR',
      appliedAmountMinor: 300,
      occurredLocalDate: '2026-12-02',
      ...over,
    }) as Refund;

  it('counts expenses in their month and refunds in theirs, per currency', () => {
    const months = merchantSpending(
      [
        tx({}),
        tx({ id: 't2', amountMinor: 500, occurredLocalDate: '2026-12-01' }),
        tx({ id: 't3', currency: 'USD', amountMinor: 200, occurredLocalDate: '2026-12-05' }),
        tx({ id: 't4', kind: 'income', amountMinor: 9999, occurredLocalDate: '2026-12-05' }),
        tx({ id: 't5', status: 'void', occurredLocalDate: '2026-12-05' }),
        tx({}),
      ],
      [refund({}), refund({ id: 'r2', originalTransactionId: 'other' })],
    );
    expect(months).toEqual([
      { month: '2026-12', currency: 'SAR', grossMinor: 500, refundsMinor: 300, netMinor: 200 },
      { month: '2026-12', currency: 'USD', grossMinor: 200, refundsMinor: 0, netMinor: 200 },
      { month: '2026-11', currency: 'SAR', grossMinor: 1000, refundsMinor: 0, netMinor: 1000 },
    ]);
  });

  it('can go below zero in a month with more refunded than spent', () => {
    const months = merchantSpending([tx({})], [refund({ appliedAmountMinor: 1000 })]);
    expect(months.find((m) => m.month === '2026-12')?.netMinor).toBe(-1000);
  });
});
