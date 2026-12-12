import { describe, expect, it } from 'vitest';
import type {
  RecurringRule,
  RecurringRuleVersion,
  RecurringSchedule,
  ReminderDays,
} from '@expense-planner/contracts';
import {
  REMINDER_LIMIT,
  calendarMonth,
  occurrenceIdOf,
  reminderSchedule,
  resumeInstantOf,
  resumeIsDue,
  scheduledDates,
  type RuleReminderInput,
} from '../src/index.ts';

// EP-033 (ADR-043): reminders are worked out from the data; nothing here posts.

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const TZ = 'Asia/Riyadh'; // UTC+3, no daylight saving
const NOW = '2026-12-01T06:00:00.000Z'; // 09:00 in Riyadh, 1 December

const schedule = (over: Partial<RecurringSchedule> = {}): RecurringSchedule => ({
  frequency: 'monthly',
  interval: 1,
  weekdays: [],
  dayOfMonth: 5,
  month: null,
  anchorDate: '2026-01-01',
  localTime: '09:00',
  end: { kind: 'none' },
  ...over,
});

const version = (ruleId: string, s: RecurringSchedule, n = 0x100): RecurringRuleVersion => ({
  id: uuid(n),
  ownerId: uuid(1),
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: uuid(2),
  ruleId,
  effectiveFrom: s.anchorDate,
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

type RuleFields = Pick<
  RecurringRule,
  'id' | 'status' | 'postingMode' | 'timeZone' | 'resumedAt' | 'pausedUntil' | 'reminderDaysBefore'
>;

const ruleInput = (
  over: Partial<RuleFields> = {},
  s: RecurringSchedule = schedule(),
  extra: Partial<RuleReminderInput> = {},
): RuleReminderInput => {
  const rule: RuleFields = {
    id: uuid(0x10),
    status: 'active',
    postingMode: 'confirm',
    timeZone: TZ,
    resumedAt: null,
    pausedUntil: null,
    reminderDaysBefore: 1,
    ...over,
  };
  return {
    scan: { rule, versions: [version(rule.id, s)], lastDate: '2026-11-05', existingCount: 0 },
    pending: [],
    occurrenceIdOf: (date) => occurrenceIdOf(rule.id, date),
    ...extra,
  };
};

const schedulefor = (rules: RuleReminderInput[], debts = [], now = NOW) =>
  reminderSchedule({ rules, debts, timeZone: TZ }, now);

describe('reminders of recurring rules', () => {
  it.each<[ReminderDays, string]>([
    [0, '2026-12-05T06:00:00.000Z'],
    [1, '2026-12-04T06:00:00.000Z'],
    [2, '2026-12-03T06:00:00.000Z'],
    [3, '2026-12-02T06:00:00.000Z'],
    [7, '2026-11-28T06:00:00.000Z'],
  ])('%i days before comes at the rule time on that day', (days, fireAt) => {
    const [first] = schedulefor([ruleInput({ reminderDaysBefore: days })]);
    expect(first).toMatchObject({
      kind: 'occurrence',
      date: '2026-12-05',
      fireAt,
      dueAt: '2026-12-05T06:00:00.000Z',
      occurrenceId: occurrenceIdOf(uuid(0x10), '2026-12-05'),
    });
  });

  it('follows the rule time, and covers the window ahead', () => {
    const list = schedulefor([ruleInput({}, schedule({ localTime: '18:30' }))]);
    expect(list.map((r) => r.date)).toEqual(['2026-12-05']);
    expect(list[0]?.fireAt).toBe('2026-12-04T15:30:00.000Z');
  });

  it('has none without a reminder, or for a stopped rule', () => {
    expect(schedulefor([ruleInput({ reminderDaysBefore: null })])).toEqual([]);
    expect(schedulefor([ruleInput({ reminderDaysBefore: undefined })])).toEqual([]);
    expect(schedulefor([ruleInput({ status: 'stopped' })])).toEqual([]);
  });

  it('has none for a paused rule, except from its date to resume', () => {
    expect(schedulefor([ruleInput({ status: 'paused' })])).toEqual([]);
    const weekly = schedule({ frequency: 'weekly', weekdays: [1], dayOfMonth: null });
    const until = schedulefor([ruleInput({ status: 'paused', pausedUntil: '2026-12-14' }, weekly)]);
    // Mondays 7 and 14 December: the 7th passes in the pause; the 14th is on the date itself.
    expect(until.map((r) => r.date)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
  });

  it('leaves out dates that have an occurrence (skipped, posted, cancelled)', () => {
    const input = ruleInput();
    const skippedDec = { ...input, scan: { ...input.scan, lastDate: '2026-12-05' } };
    // January's reminder (4 January) is past the 30 days ahead.
    expect(schedulefor([skippedDec])).toEqual([]);
  });

  it('reminds of a pending occurrence made early that is still to come', () => {
    const input = ruleInput();
    const early = {
      ...input,
      scan: { ...input.scan, lastDate: '2026-12-05' },
      pending: [
        {
          id: occurrenceIdOf(uuid(0x10), '2026-12-05'),
          scheduledDate: '2026-12-05',
          versionId: uuid(0x100),
        },
      ],
    };
    expect(schedulefor([early]).map((r) => r.date)).toEqual(['2026-12-05']);
  });

  it('has none once the occurrence is due, even if the reminder time passed', () => {
    const at = '2026-12-05T06:00:00.000Z';
    expect(schedulefor([ruleInput()], [], at).map((r) => r.date)).toEqual(['2027-01-05']);
    expect(schedulefor([ruleInput()], [], '2026-12-05T05:59:00.000Z')[0]?.date).toBe('2026-12-05');
  });

  it('keeps a reminder whose time has passed while the occurrence is still to come (web)', () => {
    const at = '2026-12-04T12:00:00.000Z';
    const [first] = schedulefor([ruleInput()], [], at);
    expect(first?.date).toBe('2026-12-05');
    expect(first && first.fireAt < at).toBe(true);
  });

  it('marks automatic rules', () => {
    const [first] = schedulefor([ruleInput({ postingMode: 'automatic' })]);
    expect(first).toMatchObject({ automatic: true });
  });

  it('keeps ids stable between runs, and caps the list at the earliest 50', () => {
    const daily = schedule({ frequency: 'daily', dayOfMonth: null });
    const rules = [0, 1].map((n) =>
      ruleInput({ id: uuid(0x20 + n), reminderDaysBefore: 0 }, daily),
    );
    const a = schedulefor(rules);
    const b = schedulefor(rules);
    expect(a).toEqual(b);
    expect(a).toHaveLength(REMINDER_LIMIT);
    expect(new Set(a.map((r) => r.id)).size).toBe(REMINDER_LIMIT);
    expect(a.map((r) => r.fireAt)).toEqual([...a.map((r) => r.fireAt)].sort());
  });

  it('reminds only within the 30 days ahead', () => {
    const yearly = schedule({ frequency: 'yearly', month: 1, dayOfMonth: 15 });
    expect(schedulefor([ruleInput({}, yearly)])).toEqual([]);
    const soon = schedule({ frequency: 'yearly', month: 12, dayOfMonth: 31 });
    expect(schedulefor([ruleInput({ reminderDaysBefore: 0 }, soon)]).map((r) => r.date)).toEqual([
      '2026-12-31',
    ]);
  });
});

describe('reminders of debts (D2)', () => {
  const debt = (dueDate: string, days: ReminderDays | null = 3) => ({
    id: uuid(0x30),
    dueDate,
    reminderDaysBefore: days,
  });

  it('comes at 09:00 in the profile zone, the chosen days before', () => {
    const [r] = reminderSchedule({ rules: [], debts: [debt('2026-12-10')], timeZone: TZ }, NOW);
    expect(r).toMatchObject({
      kind: 'debt',
      date: '2026-12-10',
      fireAt: '2026-12-07T06:00:00.000Z',
      dueAt: '2026-12-10T21:00:00.000Z',
    });
  });

  it('has none without a reminder, or once the due date has passed', () => {
    const none = (d: ReturnType<typeof debt>) =>
      reminderSchedule({ rules: [], debts: [d], timeZone: TZ }, NOW);
    expect(none(debt('2026-12-10', null))).toEqual([]);
    expect(none(debt('2026-11-30'))).toEqual([]);
    expect(none(debt('2026-12-01'))).toHaveLength(1);
  });
});

describe('credit card payment due (EP-041, D12)', () => {
  const card = (dueDate: string, reminderDaysBefore: ReminderDays) => ({
    walletId: uuid(77),
    dueDate,
    reminderDaysBefore,
  });

  it('comes at 09:00 in the profile zone, the chosen days before, naming no amount', () => {
    const [r] = reminderSchedule(
      { rules: [], debts: [], cardDues: [card('2026-12-10', 2)], timeZone: TZ },
      NOW,
    );
    expect(r).toEqual({
      kind: 'cardDue',
      id: `card-due/${uuid(77)}/2026-12-10/2`,
      fireAt: '2026-12-08T06:00:00.000Z',
      dueAt: '2026-12-10T21:00:00.000Z',
      date: '2026-12-10',
      daysBefore: 2,
      walletId: uuid(77),
    });
  });

  it('has none once the due date has passed, or beyond the window', () => {
    const none = reminderSchedule(
      {
        rules: [],
        debts: [],
        cardDues: [card('2026-11-30', 0), card('2027-02-20', 1)],
        timeZone: TZ,
      },
      NOW,
    );
    expect(none).toEqual([]);
  });
});

describe('pause until a date (ADR-027)', () => {
  it('resumes just before the date starts, so that date is generated', () => {
    const resumedAt = resumeInstantOf('2026-12-14', TZ);
    expect(resumedAt).toBe('2026-12-13T20:59:59.999Z');
    const weekly = schedule({
      frequency: 'weekly',
      weekdays: [1],
      dayOfMonth: null,
      localTime: '00:00',
    });
    const dates = scheduledDates(
      {
        rule: { timeZone: TZ, resumedAt },
        versions: [version(uuid(0x10), weekly)],
        lastDate: '2026-11-30',
        existingCount: 0,
      },
      '2026-12-21',
    ).map((d) => d.date);
    expect(dates).toEqual(['2026-12-14', '2026-12-21']);
  });

  it('is due from the date in the rule zone', () => {
    const rule = { status: 'paused' as const, pausedUntil: '2026-12-02', timeZone: TZ };
    expect(resumeIsDue(rule, '2026-12-01T20:59:00.000Z')).toBe(false);
    expect(resumeIsDue(rule, '2026-12-01T21:00:00.000Z')).toBe(true);
    expect(resumeIsDue({ ...rule, pausedUntil: null }, NOW)).toBe(false);
    expect(resumeIsDue({ ...rule, status: 'active' }, '2026-12-03T00:00:00.000Z')).toBe(false);
  });
});

describe('calendar month (D7)', () => {
  it('starts weeks on the chosen day', () => {
    // 1 December 2026 is a Tuesday.
    const sunday = calendarMonth(2026, 12, 0);
    expect(sunday[0]).toEqual([
      null,
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(calendarMonth(2026, 12, 1)[0]?.slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(calendarMonth(2026, 12, 6)[0]?.slice(0, 4)).toEqual([null, null, null, '2026-12-01']);
  });

  it('has every day of the month once, in weeks of seven', () => {
    for (const [y, m, days] of [
      [2026, 2, 28],
      [2028, 2, 29],
      [2026, 12, 31],
    ] as const) {
      const weeks = calendarMonth(y, m, 0);
      expect(weeks.every((w) => w.length === 7)).toBe(true);
      expect(weeks.flat().filter(Boolean)).toHaveLength(days);
    }
  });
});
