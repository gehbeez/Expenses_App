// Local reminders (EP-033, ADR-043): the list each device schedules, worked out from its own data.
// A reminder only reminds: nothing here posts or changes a record. The apps hand the list to their
// notification adapter (Android) or show what has come due while a tab is open (web).
import type { DebtDirection, RemindersSwitch, Uuid } from '@expense-planner/contracts';
import {
  isOpenDebt,
  occurrenceIdOf,
  reminderSchedule,
  type InstallmentReminderInput,
  type Reminder,
  type RuleReminderInput,
} from '@expense-planner/domain';
import { schedulesByDebt } from './debtSchedules.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

/** A reminder with what its notification names: the rule's title or the debt's person (D6). */
export type ReminderNotice = Reminder & {
  title: string;
  /** Debts only. */
  direction: DebtDirection | null;
};

/** Whether this device shows reminders (ADR-043); on unless turned off. */
export async function remindersOn(deps: AppDeps): Promise<boolean> {
  return (await deps.registry.load()).reminders !== 'off';
}

export async function setRemindersOn(deps: AppDeps, on: boolean): Promise<void> {
  const value: RemindersSwitch = on ? 'on' : 'off';
  await deps.registry.update({ reminders: value });
}

/**
 * Every reminder still to come for this profile, earliest first (at most 50, within 30 days).
 * Empty when this device has reminders turned off.
 */
export async function reminderNotices(
  deps: AppDeps,
  open: OpenProfile | null,
): Promise<ReminderNotice[]> {
  if (!open || !(await remindersOn(deps))) return [];
  const { session, profile } = open;
  const now = deps.clock.now();
  const rules = (await session.recurring.listRules()).filter(
    (r) => r.deletedAt === null && r.reminderDaysBefore != null && r.status !== 'stopped',
  );
  const titles = new Map<Uuid, string>(rules.map((r) => [r.id, r.title]));
  const inputs: RuleReminderInput[] = [];
  if (rules.length > 0) {
    const versions = await session.recurring.allVersions();
    const pending = await session.recurring.occurrencesIn('pending');
    for (const rule of rules) {
      const own = versions.get(rule.id) ?? [];
      if (own.length === 0) continue;
      const withCount = own.some((v) => v.schedule.end.kind === 'count');
      const { last, count } = await session.recurring.latestOf(rule.id, { withCount });
      inputs.push({
        scan: { rule, versions: own, lastDate: last?.scheduledDate ?? null, existingCount: count },
        pending: pending.filter((o) => o.ruleId === rule.id),
        occurrenceIdOf: (date) => occurrenceIdOf(rule.id, date),
      });
    }
  }
  const allDebts = await session.debts.list();
  const debts = allDebts.filter(
    (d) => (d.reminderDaysBefore != null || d.overdueReminder === true) && d.status === 'posted',
  );
  const openDebts = [];
  const installments: InstallmentReminderInput[] = [];
  const debtInfo = new Map<Uuid, { title: string; direction: DebtDirection }>();
  if (debts.length > 0) {
    const settlements = await session.debts.listSettlements();
    const people = new Map((await session.people.list()).map((p) => [p.id, p.name]));
    // EP-038 (D7, Q3): a scheduled debt reminds of each unpaid installment of the schedule in
    // force, never of a paid, closed or superseded one; its single due date then reminds nothing.
    const schedules = await schedulesByDebt(deps, open, { debts, settlements });
    for (const debt of debts) {
      const own = settlements.filter((s) => s.debtId === debt.id);
      if (!isOpenDebt(debt, own) || debt.writeOff !== null) continue;
      const name = debt.personId === null ? debt.counterpartyName : people.get(debt.personId);
      const schedule = schedules.get(debt.id);
      if (schedule) {
        debtInfo.set(debt.id, { title: name ?? '', direction: debt.direction });
        for (const row of schedule.rows) {
          if (row.remainingMinor <= 0 || row.status === 'closed') continue;
          installments.push({
            debtId: debt.id,
            itemId: row.item.id,
            dueDate: row.item.dueDate,
            reminderDaysBefore: debt.reminderDaysBefore,
            overdueReminder: debt.overdueReminder === true,
          });
        }
        continue;
      }
      if (debt.dueDate === null || debt.reminderDaysBefore == null) continue;
      openDebts.push({
        id: debt.id,
        dueDate: debt.dueDate as string,
        reminderDaysBefore: debt.reminderDaysBefore,
      });
      debtInfo.set(debt.id, { title: name ?? '', direction: debt.direction });
    }
  }
  return reminderSchedule(
    { rules: inputs, debts: openDebts, installments, timeZone: profile.timeZone },
    now,
  ).map((r): ReminderNotice =>
    r.kind === 'occurrence'
      ? { ...r, title: titles.get(r.ruleId) ?? '', direction: null }
      : {
          ...r,
          title: debtInfo.get(r.debtId)?.title ?? '',
          direction: debtInfo.get(r.debtId)?.direction ?? null,
        },
  );
}
