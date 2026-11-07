import type { RecurringSchedule } from '@expense-planner/contracts';
import type { Language } from './locale.ts';
import { formatLocalDate } from './locale.ts';
import { translate, type MessageKey } from './messages/index.ts';

// S20 (EP-018): a rule's schedule in words, shared by web and mobile.

/** "Every 2 weeks on Sunday, Wednesday, at 09:00", plus its end when it has one. */
export function describeSchedule(schedule: RecurringSchedule, language: Language): string {
  const t = (key: MessageKey, params: Record<string, string> = {}) =>
    translate(language, key, params);
  const n = String(schedule.interval);
  const many = schedule.interval > 1;
  const day = String(schedule.dayOfMonth ?? '');
  let text: string;
  switch (schedule.frequency) {
    case 'daily':
      text = many ? t('rec.every.dailyN', { n }) : t('rec.every.daily');
      break;
    case 'weekly': {
      const days = schedule.weekdays
        .map((d) => t(`weekday.${d}` as MessageKey))
        .join(language === 'ar' ? '، ' : ', ');
      text = t(many ? 'rec.every.weeklyN' : 'rec.every.weekly', { n, days });
      break;
    }
    case 'monthly':
      text = t(many ? 'rec.every.monthlyN' : 'rec.every.monthly', { n, day });
      break;
    case 'yearly':
      text = t(many ? 'rec.every.yearlyN' : 'rec.every.yearly', {
        n,
        day,
        month: t(`month.${schedule.month ?? 1}` as MessageKey),
      });
      break;
  }
  const parts = [t('rec.scheduleAt', { schedule: text, time: schedule.localTime })];
  if (schedule.end.kind === 'until') {
    parts.push(t('rec.ends.until', { date: formatLocalDate(schedule.end.date, language) }));
  } else if (schedule.end.kind === 'count') {
    parts.push(t('rec.ends.count', { count: String(schedule.end.count) }));
  }
  return parts.join(language === 'ar' ? '، ' : '. ');
}
