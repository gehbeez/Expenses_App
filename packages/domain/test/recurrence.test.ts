import { describe, expect, it } from 'vitest';
import type { RecurringRuleVersion, RecurringSchedule } from '@expense-planner/contracts';
import {
  dueDates,
  entryIdsOf,
  nextScheduledDate,
  occurrenceIdOf,
  postingIdsOf,
  scheduledDates,
  scheduledInstant,
  scheduledOn,
  versionOn,
  upcomingDates,
  type ScanInput,
} from '../src/index.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const RULE = uuid(0x18);
const TZ = 'Asia/Riyadh';

// Domain tests may import only types from contracts (ADR-009); schema checks live in contracts.
const schedule = (over: Partial<RecurringSchedule>): RecurringSchedule => ({
  frequency: 'monthly',
  interval: 1,
  weekdays: [],
  dayOfMonth: 31,
  month: null,
  anchorDate: '2026-01-01',
  localTime: '09:00',
  end: { kind: 'none' },
  ...over,
});

let versionNo = 0x100;
const version = (s: RecurringSchedule, effectiveFrom = s.anchorDate): RecurringRuleVersion => ({
  id: uuid(versionNo++),
  ownerId: uuid(1),
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: uuid(2),
  ruleId: RULE,
  effectiveFrom,
  defaults: {
    type: 'expense',
    amountMinor: 300000,
    walletId: uuid(3),
    destinationWalletId: null,
    destinationAmountMinor: null,
    categoryId: uuid(4),
    priority: null,
    note: null,
    excludeFromBalance: false,
    feeMinor: null,
  },
  schedule: s,
});

const scan = (versions: RecurringRuleVersion[], over: Partial<ScanInput> = {}): ScanInput => ({
  rule: { timeZone: TZ, resumedAt: null },
  versions,
  lastDate: null,
  existingCount: 0,
  ...over,
});

const datesOf = (input: ScanInput, through: string) =>
  scheduledDates(input, through).map((s) => s.date);

describe('schedules (F-04.01 worked examples)', () => {
  it('the 31st falls on the last day of shorter months', () => {
    const dates = datesOf(scan([version(schedule({}))]), '2026-12-31');
    expect(dates).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
      '2026-07-31',
      '2026-08-31',
      '2026-09-30',
      '2026-10-31',
      '2026-11-30',
      '2026-12-31',
    ]);
  });

  it('29 February falls on 28 February outside leap years', () => {
    const s = schedule({ frequency: 'yearly', month: 2, dayOfMonth: 29, anchorDate: '2027-01-01' });
    expect(datesOf(scan([version(s)]), '2030-12-31')).toEqual([
      '2027-02-28',
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
    ]);
  });

  it('every 2 weeks on Sunday and Wednesday, counted from the start week', () => {
    // 2026-11-04 is a Wednesday; its week starts on Sunday 2026-11-01.
    const s = schedule({
      frequency: 'weekly',
      interval: 2,
      weekdays: [0, 3],
      dayOfMonth: null,
      anchorDate: '2026-11-04',
    });
    expect(datesOf(scan([version(s)]), '2026-12-06')).toEqual([
      '2026-11-04',
      '2026-11-15',
      '2026-11-18',
      '2026-11-29',
      '2026-12-02',
    ]);
  });

  it('daily every 3 days, and monthly every 2 months', () => {
    const daily = schedule({ frequency: 'daily', interval: 3, dayOfMonth: null });
    expect(datesOf(scan([version(daily)]), '2026-01-10')).toEqual([
      '2026-01-01',
      '2026-01-04',
      '2026-01-07',
      '2026-01-10',
    ]);
    const bimonthly = schedule({ interval: 2, dayOfMonth: 15, anchorDate: '2026-01-20' });
    expect(datesOf(scan([version(bimonthly)]), '2026-08-31')).toEqual([
      '2026-03-15',
      '2026-05-15',
      '2026-07-15',
    ]);
  });

  it('an end date and an occurrence count stop the rule (F-04.02)', () => {
    const until = schedule({ dayOfMonth: 1, end: { kind: 'until', date: '2026-03-01' } });
    expect(datesOf(scan([version(until)]), '2027-01-01')).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
    ]);
    const twelve = schedule({ dayOfMonth: 1, end: { kind: 'count', count: 12 } });
    expect(datesOf(scan([version(twelve)]), '2030-01-01')).toHaveLength(12);
    // Skipped occurrences count too (D1): 10 already exist, so 2 remain.
    expect(
      datesOf(scan([version(twelve)], { lastDate: '2026-10-01', existingCount: 10 }), '2030-01-01'),
    ).toEqual(['2026-11-01', '2026-12-01']);
  });

  it('nothing is scheduled before the start date', () => {
    expect(scheduledOn(schedule({ anchorDate: '2026-02-01' }), '2026-01-31')).toBe(false);
  });
});

describe('versions and pauses (F-04.05, F-04.06)', () => {
  it('a version applies from its effective date; earlier dates keep the old one', () => {
    const v1 = version(schedule({ dayOfMonth: 1 }));
    const v2 = version(schedule({ dayOfMonth: 1, anchorDate: '2026-01-01' }), '2026-04-01');
    const found = scheduledDates(scan([v1, v2]), '2026-05-31');
    expect(found.map((s) => [s.date, s.version.id])).toEqual([
      ['2026-01-01', v1.id],
      ['2026-02-01', v1.id],
      ['2026-03-01', v1.id],
      ['2026-04-01', v2.id],
      ['2026-05-01', v2.id],
    ]);
    expect(versionOn([v1, v2], '2026-03-31')?.id).toBe(v1.id);
  });

  it('a new schedule counts from its own start', () => {
    const v1 = version(schedule({ dayOfMonth: 1 }));
    const weekly = schedule({
      frequency: 'weekly',
      weekdays: [5],
      dayOfMonth: null,
      anchorDate: '2026-03-10',
    });
    expect(datesOf(scan([v1, version(weekly, '2026-03-10')]), '2026-03-31')).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
      '2026-03-13',
      '2026-03-20',
      '2026-03-27',
    ]);
  });

  it('dates that passed during a pause are never generated', () => {
    const daily = version(schedule({ frequency: 'daily', dayOfMonth: null }));
    // Paused after 3 January's occurrence, resumed on 10 January at 10:00 Riyadh time.
    const input = scan([daily], {
      lastDate: '2026-01-03',
      existingCount: 3,
      rule: { timeZone: TZ, resumedAt: '2026-01-10T07:00:00.000Z' },
    });
    expect(datesOf(input, '2026-01-12')).toEqual(['2026-01-11', '2026-01-12']);
  });
});

describe('due dates and the next date', () => {
  const monthly = [version(schedule({ dayOfMonth: 5 }))];

  it('an occurrence is due once its date at 09:00 local has passed (D2)', () => {
    // 09:00 in Riyadh is 06:00 UTC.
    expect(dueDates(scan(monthly), '2026-01-05T05:59:00.000Z').map((s) => s.date)).toEqual([]);
    expect(dueDates(scan(monthly), '2026-01-05T06:00:00.000Z').map((s) => s.date)).toEqual([
      '2026-01-05',
    ]);
    expect(scheduledInstant('2026-01-05', { localTime: '09:00' }, TZ)).toBe(
      '2026-01-05T06:00:00.000Z',
    );
  });

  it('due dates start after the latest existing occurrence', () => {
    const input = scan(monthly, { lastDate: '2026-02-05', existingCount: 2 });
    expect(dueDates(input, '2026-04-10T00:00:00.000Z').map((s) => s.date)).toEqual([
      '2026-03-05',
      '2026-04-05',
    ]);
  });

  it('the next date is the first still to come, or null once the rule is completed', () => {
    expect(nextScheduledDate(scan(monthly), '2026-01-05T05:00:00.000Z')?.date).toBe('2026-01-05');
    expect(nextScheduledDate(scan(monthly), '2026-01-05T07:00:00.000Z')?.date).toBe('2026-02-05');
    const yearly = [
      version(schedule({ frequency: 'yearly', interval: 4, month: 2, dayOfMonth: 29 })),
    ];
    expect(nextScheduledDate(scan(yearly), '2026-03-01T00:00:00.000Z')?.date).toBe('2030-02-28');
    const counted = [version(schedule({ dayOfMonth: 5, end: { kind: 'count', count: 2 } }))];
    expect(
      nextScheduledDate(
        scan(counted, { lastDate: '2026-02-05', existingCount: 2 }),
        '2026-02-06T00:00:00.000Z',
      ),
    ).toBeNull();
  });
});

describe('deterministic ids (ADR-016, ADR-027)', () => {
  it('the same occurrence always gets the same ids, and different ones differ', () => {
    const a: string = occurrenceIdOf(RULE, '2026-05-01');
    expect(occurrenceIdOf(RULE, '2026-05-01')).toBe(a);
    expect(occurrenceIdOf(RULE, '2026-06-01')).not.toBe(a);
    expect(occurrenceIdOf(uuid(0x19), '2026-05-01')).not.toBe(a);
    expect(postingIdsOf(a)).toEqual(postingIdsOf(a));
    const p = postingIdsOf(a);
    const ids = [p.transactionId, p.transferId, p.feeId, p.idempotencyKey];
    expect(new Set(ids).size).toBe(4);
    const first = entryIdsOf(a);
    const second = entryIdsOf(a);
    const run = (g: { newId(): string }) => [g.newId(), g.newId(), g.newId()];
    const entries = run(first);
    expect(run(second)).toEqual(entries);
    expect(new Set([...entries, ...ids, a]).size).toBe(8);
    for (const id of [a, ...ids, ...entries]) expect(id[14]).toBe('5');
  });
});

describe('upcoming dates (EP-032, F-04.08)', () => {
  const at = (iso: string) => new Date(Date.parse(iso)).toISOString();
  const dates = (input: ScanInput, now: string, through: string) =>
    upcomingDates(input, at(now), through).map((s) => s.date);
  const weekly = version(
    schedule({ frequency: 'weekly', weekdays: [0, 3], dayOfMonth: null, anchorDate: '2026-11-01' }),
  );

  it('lists the next 7 and 30 days, and starts with today while its time is still to come', () => {
    // Sunday 1 Nov 2026 at 08:00 in Riyadh: today's 09:00 is still to come.
    const input = scan([weekly]);
    expect(dates(input, '2026-11-01T08:00:00+03:00', '2026-11-07')).toEqual([
      '2026-11-01',
      '2026-11-04',
    ]);
    expect(dates(input, '2026-11-01T10:00:00+03:00', '2026-11-07')).toEqual(['2026-11-04']);
    expect(dates(input, '2026-11-01T10:00:00+03:00', '2026-11-30')).toHaveLength(8);
  });

  it('skips dates that already have an occurrence (posted, skipped or held early)', () => {
    const input = scan([weekly], { lastDate: '2026-11-04', existingCount: 2 });
    expect(dates(input, '2026-11-01T10:00:00+03:00', '2026-11-11')).toEqual([
      '2026-11-08',
      '2026-11-11',
    ]);
  });

  it('uses the version in force on each date, and stops at a count end', () => {
    const first = version(schedule({ dayOfMonth: 5, anchorDate: '2026-11-01' }));
    const later = version(schedule({ dayOfMonth: 20, anchorDate: '2026-11-01' }), '2027-01-01');
    const found = upcomingDates(
      scan([first, later]),
      at('2026-11-01T10:00:00+03:00'),
      '2027-02-28',
    );
    expect(found.map((s) => [s.date, s.version.id])).toEqual([
      ['2026-11-05', first.id],
      ['2026-12-05', first.id],
      ['2027-01-20', later.id],
      ['2027-02-20', later.id],
    ]);
    const counted = version(
      schedule({ dayOfMonth: 5, anchorDate: '2026-11-01', end: { kind: 'count', count: 3 } }),
    );
    const input = scan([counted], { lastDate: '2026-11-05', existingCount: 1 });
    expect(dates(input, '2026-11-06T10:00:00+03:00', '2027-12-31')).toEqual([
      '2026-12-05',
      '2027-01-05',
    ]);
  });

  it('leaves out dates that passed during a pause', () => {
    const daily = version(
      schedule({ frequency: 'daily', dayOfMonth: null, anchorDate: '2026-11-01' }),
    );
    const input = scan([daily], {
      rule: { timeZone: TZ, resumedAt: at('2026-11-03T12:00:00+03:00') },
    });
    expect(dates(input, '2026-11-03T12:00:00+03:00', '2026-11-05')).toEqual([
      '2026-11-04',
      '2026-11-05',
    ]);
  });
});
