import { describe, expect, it } from 'vitest';
import type { RecurringSchedule } from '@expense-planner/contracts';
import { describeSchedule } from '../src/index.ts';

const base: RecurringSchedule = {
  frequency: 'monthly',
  interval: 1,
  weekdays: [],
  dayOfMonth: 31,
  month: null,
  anchorDate: '2026-11-01',
  localTime: '09:00',
  end: { kind: 'none' },
};

describe('describeSchedule (S20)', () => {
  it('names every frequency in English and Arabic', () => {
    expect(describeSchedule(base, 'en')).toBe('Every month on day 31, at 09:00');
    expect(
      describeSchedule({ ...base, frequency: 'daily', dayOfMonth: null, interval: 3 }, 'en'),
    ).toBe('Every 3 days, at 09:00');
    const weekly = { ...base, frequency: 'weekly' as const, dayOfMonth: null, weekdays: [0, 3] };
    expect(describeSchedule(weekly, 'en')).toBe('Every week on Sunday, Wednesday, at 09:00');
    expect(describeSchedule(weekly, 'ar')).toBe('كل أسبوع يوم الأحد، الأربعاء، الساعة 09:00');
    expect(describeSchedule({ ...base, frequency: 'yearly', month: 3, dayOfMonth: 5 }, 'en')).toBe(
      'Every year on 5 March, at 09:00',
    );
  });

  it('adds the end', () => {
    expect(describeSchedule({ ...base, end: { kind: 'count', count: 12 } }, 'en')).toBe(
      'Every month on day 31, at 09:00. 12 times in all',
    );
    expect(
      describeSchedule({ ...base, end: { kind: 'until', date: '2027-06-30' } }, 'en'),
    ).toContain('Until Jun 30, 2027');
  });
});
