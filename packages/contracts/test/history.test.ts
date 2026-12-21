import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY_FILTER,
  HistoryFilterSchema,
  compareDecimalStrings,
  isEmptyHistoryFilter,
} from '../src/index.ts';

describe('HistoryFilterSchema (S19, EP-011)', () => {
  it('defaults to no filters', () => {
    expect(EMPTY_HISTORY_FILTER).toEqual({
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
    });
    expect(isEmptyHistoryFilter(EMPTY_HISTORY_FILTER)).toBe(true);
    expect(isEmptyHistoryFilter(HistoryFilterSchema.parse({ currencies: ['SAR'] }))).toBe(false);
    expect(isEmptyHistoryFilter(HistoryFilterSchema.parse({ text: '  ' }))).toBe(true);
    expect(isEmptyHistoryFilter(HistoryFilterSchema.parse({ types: ['income'] }))).toBe(false);
  });

  it('rejects a start after the end and a minimum above the maximum', () => {
    expect(HistoryFilterSchema.safeParse({ from: '2026-11-02', to: '2026-11-01' }).success).toBe(
      false,
    );
    expect(HistoryFilterSchema.safeParse({ from: '2026-11-01', to: '2026-11-01' }).success).toBe(
      true,
    );
    expect(HistoryFilterSchema.safeParse({ minAmount: '10.5', maxAmount: '9.75' }).success).toBe(
      false,
    );
    expect(HistoryFilterSchema.safeParse({ minAmount: '10', maxAmount: '10.00' }).success).toBe(
      true,
    );
  });

  it('accepts only unsigned decimal amounts and known facet values', () => {
    for (const bad of ['-1', '1e3', '1,5', '', '.5', '1.1234567']) {
      expect(HistoryFilterSchema.safeParse({ minAmount: bad }).success).toBe(false);
    }
    expect(HistoryFilterSchema.safeParse({ types: ['opening'] }).success).toBe(false);
    expect(HistoryFilterSchema.safeParse({ walletIds: ['not-a-uuid'] }).success).toBe(false);
    expect(HistoryFilterSchema.safeParse({ extra: 1 }).success).toBe(false);
  });

  it('compares decimal strings exactly', () => {
    expect(compareDecimalStrings('10', '10.000000')).toBe(0);
    expect(compareDecimalStrings('0.1', '0.09')).toBe(1);
    expect(compareDecimalStrings('999999999999999.999999', '1000000000000000')).toBe(-1);
  });
});
