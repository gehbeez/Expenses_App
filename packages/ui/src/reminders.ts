import type { DebtDirection, ReminderDays } from '@expense-planner/contracts';
import type { Language } from './locale.ts';
import { translate, type MessageKey } from './messages/index.ts';

// EP-033 (ADR-043): reminder wording shared by web and Android. A notification names the rule or
// the person and when; never an amount (D6).

export const REMINDER_CHOICES: readonly ReminderDays[] = [0, 1, 2, 3, 7];

/** "On the day", "1 day before", … or "No reminder". */
export function reminderChoiceLabel(days: ReminderDays | null | undefined, language: Language) {
  return days === null || days === undefined
    ? translate(language, 'reminder.off')
    : translate(language, `reminder.days.${String(days)}` as MessageKey);
}

export interface ReminderTextInput {
  kind: 'occurrence' | 'debt' | 'cardDue';
  title: string;
  daysBefore: ReminderDays;
  automatic?: boolean;
  direction?: DebtDirection | null;
  /** EP-038 (Q3): an installment; `overdue` for the one reminder the day after its due date. */
  installment?: { overdue: boolean } | undefined;
}

/** The notification's title and body. */
export function reminderText(
  r: ReminderTextInput,
  language: Language,
): { title: string; body: string } {
  const t = (key: MessageKey, params: Record<string, string> = {}) =>
    translate(language, key, params);
  const auto = r.kind === 'occurrence' && r.automatic === true;
  const body = r.installment?.overdue
    ? t('reminder.body.overdue')
    : r.daysBefore <= 2
      ? t(`reminder.body.${auto ? 'auto' : 'due'}.${String(r.daysBefore)}` as MessageKey)
      : t(auto ? 'reminder.body.autoIn' : 'reminder.body.dueIn', { n: String(r.daysBefore) });
  const title =
    r.kind === 'debt'
      ? t(r.direction === 'receivable' ? 'reminder.title.owed' : 'reminder.title.owe', {
          name: r.title,
        })
      : r.kind === 'cardDue'
        ? t('reminder.title.cardDue', { name: r.title })
        : r.title;
  return { title, body };
}
