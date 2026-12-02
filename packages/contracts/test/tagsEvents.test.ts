// EP-039 (ADR-045): the stored shapes of tags and events.
import { describe, expect, it } from 'vitest';
import { EventSchema, HistoryFilterSchema, TagSchema } from '../src/index.ts';

const meta = {
  id: '00000000-0000-4000-8000-000000000001',
  ownerId: '00000000-0000-4000-8000-000000000002',
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: '00000000-0000-4000-8000-000000000003',
};
const event = {
  ...meta,
  name: 'Trip',
  startDate: '2026-12-10',
  endDate: null,
  note: null,
  budgetMinor: null,
  budgetCurrency: null,
  archivedAt: null,
};

describe('TagSchema', () => {
  it('takes names of 1 to 40 characters', () => {
    expect(TagSchema.safeParse({ ...meta, name: 'سفر' }).success).toBe(true);
    expect(TagSchema.safeParse({ ...meta, name: 'x'.repeat(40) }).success).toBe(true);
    expect(TagSchema.safeParse({ ...meta, name: 'x'.repeat(41) }).success).toBe(false);
    expect(TagSchema.safeParse({ ...meta, name: '   ' }).success).toBe(false);
  });
});

describe('EventSchema', () => {
  it('ends on or after its start', () => {
    expect(EventSchema.safeParse({ ...event, endDate: '2026-12-10' }).success).toBe(true);
    expect(EventSchema.safeParse({ ...event, endDate: '2026-12-09' }).success).toBe(false);
  });

  it('has a budget amount and currency together, or neither', () => {
    expect(
      EventSchema.safeParse({ ...event, budgetMinor: 5000, budgetCurrency: 'SAR' }).success,
    ).toBe(true);
    expect(EventSchema.safeParse({ ...event, budgetMinor: 5000 }).success).toBe(false);
    expect(EventSchema.safeParse({ ...event, budgetCurrency: 'SAR' }).success).toBe(false);
    expect(EventSchema.safeParse({ ...event, budgetMinor: 0, budgetCurrency: 'SAR' }).success).toBe(
      false,
    );
  });
});

describe('HistoryFilterSchema', () => {
  it('defaults the tag and event facets to empty', () => {
    expect(HistoryFilterSchema.parse({})).toMatchObject({ tagIds: [], eventIds: [] });
  });
});
