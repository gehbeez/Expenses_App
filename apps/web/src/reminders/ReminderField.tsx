'use client';

import type { ReminderDays } from '@expense-planner/contracts';
import { REMINDER_CHOICES, reminderChoiceLabel } from '@expense-planner/ui';
import Link from 'next/link';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useReminders } from './RemindersProvider.tsx';

export const REMINDERS_HREF = '/more/settings/reminders/';

/** EP-033: the reminder choice on S20 and S15. Turning one on asks for permission once. */
export function ReminderField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: ReminderDays | null;
  onChange: (days: ReminderDays | null) => void;
}) {
  const { language, t } = useLanguage();
  const { on, permission, allow } = useReminders();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {t('reminder.label')}
      </label>
      <select
        id={id}
        className="input"
        value={value === null ? '' : String(value)}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          const days = e.target.value === '' ? null : (Number(e.target.value) as ReminderDays);
          onChange(days);
          if (days !== null) void allow();
        }}
      >
        <option value="">{reminderChoiceLabel(null, language)}</option>
        {REMINDER_CHOICES.map((d) => (
          <option key={d} value={String(d)}>
            {reminderChoiceLabel(d, language)}
          </option>
        ))}
      </select>
      <p id={`${id}-hint`} className="hint">
        {t('reminder.hint')}
      </p>
      {value !== null && !on && (
        <p className="hint" data-testid="reminders-device-off">
          <Link href={REMINDERS_HREF}>{t('reminder.deviceOff')}</Link>
        </p>
      )}
      {value !== null && on && permission === 'denied' && (
        <p className="hint">
          {t('settings.reminders.permission', {
            state: t('settings.reminders.permission.denied'),
          })}
        </p>
      )}
    </div>
  );
}
