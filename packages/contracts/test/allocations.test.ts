// EP-048 (ADR-022): the stored shape of a split transaction.
import { describe, expect, it } from 'vitest';
import {
  ADR048_DEBT_SCHEMA_VERSION,
  ASSET_FINANCED_SCHEMA_VERSION,
  EP117_DEBT_SCHEMA_VERSION,
  ADR048_REFUND_SCHEMA_VERSION,
  ADR048_SETTLEMENT_SCHEMA_VERSION,
  AllocationsSchema,
  EP038_DEBT_SCHEMA_VERSION,
  FINANCED_TRANSACTION_SCHEMA_VERSION,
  INCOME_RETURN_REFUND_SCHEMA_VERSION,
  INCOME_TRANSACTION_RETURN_SCHEMA_VERSION,
  KNOWN_SCHEMA_VERSIONS,
  MAX_ALLOCATIONS,
  SPLIT_TRANSACTION_SCHEMA_VERSION,
  TransactionSchema,
} from '../src/index.ts';
import { MAX_SPLIT_LINES, SPLIT_SCHEMA_VERSION } from '../../domain/src/allocations.ts';
import {
  ADR048_DEBT_SCHEMA_VERSION as DOMAIN_ADR048_DEBT,
  EP117_DEBT_SCHEMA_VERSION as DOMAIN_EP117_DEBT,
  ADR048_REFUND_SCHEMA_VERSION as DOMAIN_ADR048_REFUND,
  ADR048_SETTLEMENT_SCHEMA_VERSION as DOMAIN_ADR048_SETTLEMENT,
  EP038_DEBT_SCHEMA_VERSION as DOMAIN_DEBT_VERSION,
  FINANCED_SCHEMA_VERSION,
} from '../../domain/src/debts.ts';
import { ASSET_FINANCED_SCHEMA_VERSION as DOMAIN_ASSET_FINANCED } from '../../domain/src/assets.ts';
import {
  INCOME_RETURN_SCHEMA_VERSION as DOMAIN_INCOME_RETURN,
  INCOME_TRANSACTION_RETURN_SCHEMA_VERSION as DOMAIN_INCOME_TRANSACTION_RETURN,
} from '../../domain/src/incomeReturns.ts';

const id = (n: number) => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const line = (n: number, amountMinor: number) => ({ categoryId: id(n), amountMinor, note: null });
const base = {
  id: id(1),
  ownerId: id(2),
  createdAt: '2026-11-30T09:00:00.000Z',
  updatedAt: '2026-11-30T09:00:00.000Z',
  schemaVersion: 3,
  version: 0,
  deletedAt: null,
  deviceId: id(3),
  occurredAt: '2026-11-30T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-30',
  kind: 'expense',
  walletId: id(4),
  categoryId: null,
  amountMinor: 4200,
  currency: 'SAR',
  note: null,
  priority: null,
  affectsBalance: true,
  inReports: true,
  status: 'posted',
  transferId: null,
  allocations: [line(10, 3000), line(11, 1200)],
};

describe('split transactions (ADR-022)', () => {
  it('accepts lines that add up, with no single category', () => {
    expect(TransactionSchema.safeParse(base).success).toBe(true);
  });

  it('refuses a split with a category, lines that do not add up, or one line', () => {
    expect(TransactionSchema.safeParse({ ...base, categoryId: id(10) }).success).toBe(false);
    expect(TransactionSchema.safeParse({ ...base, amountMinor: 4201 }).success).toBe(false);
    expect(AllocationsSchema.safeParse([line(10, 1)]).success).toBe(false);
    expect(AllocationsSchema.safeParse([line(10, 1), line(10, 2)]).success).toBe(false);
    expect(AllocationsSchema.safeParse([line(10, 0), line(11, 2)]).success).toBe(false);
    const many = Array.from({ length: MAX_ALLOCATIONS + 1 }, (_, i) => line(100 + i, 1));
    expect(AllocationsSchema.safeParse(many).success).toBe(false);
    expect(AllocationsSchema.safeParse(many.slice(1)).success).toBe(true);
  });

  it('domain uses the same limits (it may import only types from contracts)', () => {
    expect(MAX_SPLIT_LINES).toBe(MAX_ALLOCATIONS);
    expect(SPLIT_SCHEMA_VERSION).toBe(SPLIT_TRANSACTION_SCHEMA_VERSION);
  });

  it('domain uses the EP-038 schema versions of contracts', () => {
    expect(FINANCED_SCHEMA_VERSION).toBe(FINANCED_TRANSACTION_SCHEMA_VERSION);
    expect(DOMAIN_DEBT_VERSION).toBe(EP038_DEBT_SCHEMA_VERSION);
    expect(KNOWN_SCHEMA_VERSIONS.transactions).toBe(FINANCED_TRANSACTION_SCHEMA_VERSION);
  });

  it('domain uses the ADR-048 schema versions of contracts, the highest this app knows', () => {
    expect(DOMAIN_ADR048_DEBT).toBe(ADR048_DEBT_SCHEMA_VERSION);
    expect(DOMAIN_ADR048_REFUND).toBe(ADR048_REFUND_SCHEMA_VERSION);
    expect(DOMAIN_ADR048_SETTLEMENT).toBe(ADR048_SETTLEMENT_SCHEMA_VERSION);
    // EP-117 (ADR-054): a financed asset's debt is the highest debt version, and its asset the
    // highest asset version, so an app before EP-117 reads both as newer.
    expect(KNOWN_SCHEMA_VERSIONS.debts).toBe(EP117_DEBT_SCHEMA_VERSION);
    expect(ADR048_DEBT_SCHEMA_VERSION).toBeLessThan(EP117_DEBT_SCHEMA_VERSION);
    expect(DOMAIN_EP117_DEBT).toBe(EP117_DEBT_SCHEMA_VERSION);
    expect(KNOWN_SCHEMA_VERSIONS.assets).toBe(ASSET_FINANCED_SCHEMA_VERSION);
    expect(DOMAIN_ASSET_FINANCED).toBe(ASSET_FINANCED_SCHEMA_VERSION);
    // ADR-050 (EP-116): a return of an income transaction is the highest refund version, above
    // ADR-049's return of a charge, so an app with ADR-049 alone reads it as newer.
    expect(KNOWN_SCHEMA_VERSIONS.refunds).toBe(INCOME_TRANSACTION_RETURN_SCHEMA_VERSION);
    expect(DOMAIN_INCOME_TRANSACTION_RETURN).toBe(INCOME_TRANSACTION_RETURN_SCHEMA_VERSION);
    expect(DOMAIN_INCOME_RETURN).toBe(INCOME_RETURN_REFUND_SCHEMA_VERSION);
    expect(ADR048_REFUND_SCHEMA_VERSION).toBeLessThan(INCOME_RETURN_REFUND_SCHEMA_VERSION);
    expect(INCOME_RETURN_REFUND_SCHEMA_VERSION).toBeLessThan(
      INCOME_TRANSACTION_RETURN_SCHEMA_VERSION,
    );
    expect(KNOWN_SCHEMA_VERSIONS.debt_settlements).toBe(ADR048_SETTLEMENT_SCHEMA_VERSION);
  });
});
