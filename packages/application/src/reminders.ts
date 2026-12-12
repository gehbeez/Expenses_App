// Local reminders (EP-033, ADR-043): the list each device schedules, worked out from its own data.
// A reminder only reminds: nothing here posts or changes a record. The apps hand the list to their
// notification adapter (Android) or show what has come due while a tab is open (web).
import type { DebtDirection, RemindersSwitch, Uuid } from '@expense-planner/contracts';
import {
  isOpenDebt,
  statementCycle,
  type CardDueReminderInput,
  occurrenceIdOf,
  reminderSchedule,
  type InstallmentReminderInput,
  type Reminder,
  type RuleReminderInput,
} from '@expense-planner/domain';
import { creditPanel } from './cards.ts';
import { schedulesByDebt } from './debtSchedules.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

/**
 * A reminder with what its notification names: the rule's title, the debt's person (D6) or the
 * credit wallet's name (EP-041).
 */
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
        dueDate: debt.dueDate,
        reminderDaysBefore: debt.reminderDaysBefore,
      });
      debtInfo.set(debt.id, { title: name ?? '', direction: debt.direction });
    }
  }
  // EP-041 (D12): a credit wallet with a statement day, a due day and a reminder choice reminds
  // of its next payment due dates, naming the wallet and no amount.
  const cardDues: CardDueReminderInput[] = [];
  const walletNames = new Map<Uuid, string>();
  for (const wallet of await session.wallets.list()) {
    if (wallet.type !== 'credit' || wallet.archivedAt !== null || wallet.deletedAt !== null)
      continue;
    const details = await session.walletDetails.get(wallet.id);
    const days = details?.dueReminderDaysBefore;
    if (!details || days == null || details.statementDay == null) continue;
    const panel = await creditPanel(deps, open, wallet.id);
    if (!panel?.cycle) continue;
    walletNames.set(wallet.id, wallet.name);
    // The last statement's due date reminds until what is left on it is paid; the next one's
    // statement is not out yet, so it always reminds.
    if (panel.figures.leftToPayMinor > 0) {
      cardDues.push({
        walletId: wallet.id,
        dueDate: panel.cycle.dueDate,
        reminderDaysBefore: days,
      });
    }
    const due = details.paymentDueDay ?? details.statementDay;
    const next = statementCycle(details.statementDay, due, panel.cycle.nextStatement);
    if (next.dueDate !== panel.cycle.dueDate) {
      cardDues.push({ walletId: wallet.id, dueDate: next.dueDate, reminderDaysBefore: days });
    }
  }
  return reminderSchedule(
    { rules: inputs, debts: openDebts, installments, cardDues, timeZone: profile.timeZone },
    now,
  ).map((r): ReminderNotice =>
    r.kind === 'occurrence'
      ? { ...r, title: titles.get(r.ruleId) ?? '', direction: null }
      : r.kind === 'cardDue'
        ? { ...r, title: walletNames.get(r.walletId) ?? '', direction: null }
        : {
            ...r,
            title: debtInfo.get(r.debtId)?.title ?? '',
            direction: debtInfo.get(r.debtId)?.direction ?? null,
          },
  );
}
