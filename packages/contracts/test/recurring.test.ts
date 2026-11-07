import { describe, expect, it } from 'vitest';
import {
  RecurringDefaultsSchema,
  RecurringOccurrenceSchema,
  RecurringScheduleSchema,
  type RecurringDefaults,
  type RecurringSchedule,
} from '../src/index.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const schedule: RecurringSchedule = {
  frequency: 'monthly',
  interval: 1,
  weekdays: [],
  dayOfMonth: 31,
  month: null,
  anchorDate: '2026-01-01',
  localTime: '09:00',
  end: { kind: 'none' },
};

const defaults: RecurringDefaults = {
  type: 'expense',
  amountMinor: 300000,
  walletId: uuid(1),
  destinationWalletId: null,
  destinationAmountMinor: null,
  categoryId: uuid(2),
  priority: null,
  note: null,
  excludeFromBalance: false,
  feeMinor: null,
};

describe('recurring contracts (EP-018, ADR-016)', () => {
  it('rejects schedules that do not make sense', () => {
    const ok = (over: Partial<RecurringSchedule>) =>
      RecurringScheduleSchema.safeParse({ ...schedule, ...over }).success;
    expect(ok({})).toBe(true);
    expect(ok({ frequency: 'weekly', dayOfMonth: null, weekdays: [] })).toBe(false);
    expect(ok({ frequency: 'weekly', dayOfMonth: null, weekdays: [3, 1] })).toBe(false);
    expect(ok({ frequency: 'weekly', dayOfMonth: null, weekdays: [1, 1] })).toBe(false);
    expect(ok({ frequency: 'weekly', dayOfMonth: null, weekdays: [0, 6] })).toBe(true);
    expect(ok({ frequency: 'daily', dayOfMonth: null, weekdays: [1] })).toBe(false);
    expect(ok({ frequency: 'yearly' })).toBe(false);
    expect(ok({ frequency: 'yearly', month: 2 })).toBe(true);
    expect(ok({ dayOfMonth: null })).toBe(false);
    expect(ok({ interval: 0 })).toBe(false);
    expect(ok({ end: { kind: 'until', date: '2025-12-31' } })).toBe(false);
    expect(ok({ end: { kind: 'count', count: 0 } })).toBe(false);
    expect(ok({ localTime: '24:00' })).toBe(false);
    expect(ok({ localTime: '9:00' })).toBe(false);
  });

  it('defaults follow the S04 rules for each type', () => {
    const ok = (over: Partial<RecurringDefaults>) =>
      RecurringDefaultsSchema.safeParse({ ...defaults, ...over }).success;
    expect(ok({})).toBe(true);
    expect(ok({ categoryId: null })).toBe(false);
    expect(ok({ type: 'income', priority: 'essential' })).toBe(false);
    expect(ok({ feeMinor: 100 })).toBe(false);
    expect(ok({ amountMinor: 0 })).toBe(false);
    const transfer = { type: 'transfer' as const, categoryId: null, destinationWalletId: uuid(3) };
    expect(ok(transfer)).toBe(true);
    expect(ok({ ...transfer, feeMinor: 100 })).toBe(true);
    expect(ok({ ...transfer, destinationWalletId: null })).toBe(false);
    expect(ok({ ...transfer, excludeFromBalance: true })).toBe(false);
  });

  it('a posted occurrence names what it posted, and only a posted one does', () => {
    const occurrence = {
      id: uuid(10),
      ownerId: uuid(11),
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      schemaVersion: 1,
      version: 0,
      deletedAt: null,
      deviceId: uuid(12),
      ruleId: uuid(13),
      scheduledDate: '2026-11-01',
      status: 'pending',
      versionId: null,
      transactionId: null,
      transferId: null,
      blockedReason: null,
    };
    const ok = (over: object) =>
      RecurringOccurrenceSchema.safeParse({ ...occurrence, ...over }).success;
    expect(ok({})).toBe(true);
    expect(ok({ status: 'posted' })).toBe(false);
    expect(ok({ status: 'posted', transactionId: uuid(14) })).toBe(true);
    expect(ok({ status: 'skipped', transferId: uuid(14) })).toBe(false);
  });
});
