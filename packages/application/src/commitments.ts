// EP-056: commitments on Home (Batch 8, D2). What is coming up: recurring entries waiting for
// confirmation, recurring dates in the next 7 days and debts due within 7 days or overdue. A
// projection only: nothing here posts, and no amount counts in any balance, budget or report
// (EP-032). EP-038 PR B: a debt with a repayment schedule shows its unpaid installments due in
// the next 7 days or overdue, in place of its single due date.
import type { CurrencyCode, DebtDirection, LocalDate, Uuid } from '@expense-planner/contracts';
import { addDays, localDateOf, type DebtSchedule } from '@expense-planner/domain';
import { schedulesByDebt } from './debtSchedules.ts';
import { OPEN_STATUSES, debtSummariesOf, type DebtSummary } from './debts.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { upcomingOccurrences } from './recurringScreens.ts';
import type { EntryType } from './transactions.ts';

/** D2: recurring dates and debts due in the next 7 days, today included. */
export const COMMITMENT_DAYS = 7;
/** D2: at most this many rows on the Home card; "See all" opens S20 Upcoming. */
export const HOME_COMMITMENTS = 5;

export type CommitmentKind = 'waiting' | 'scheduled' | 'debt';

export interface CommitmentRow {
  /** Stable across reads, for list keys. */
  key: string;
  kind: CommitmentKind;
  date: LocalDate;
  /** The rule's title, or the debt's counterparty. */
  title: string;
  /** Its date is before today: a confirmation still waiting, or a debt past its due date. */
  overdue: boolean;
  currency: CurrencyCode;
  /** The rule's amount (a transfer's leaving amount), or what a debt still owes. */
  amountMinor: number;
  /** Recurring rows only. */
  type: EntryType | null;
  /** Debt rows only. */
  direction: DebtDirection | null;
  ruleId: Uuid | null;
  /** A pending occurrence: "waiting" rows, and dates held early ("Edit next"). */
  occurrenceId: Uuid | null;
  debtId: Uuid | null;
  /** A transfer between currencies: only its leaving amount is known (Batch 1). */
  crossCurrency: boolean;
  /**
   * EP-038: an installment of the debt's schedule: its place and the schedule's length, and the
   * interest expected with it (a forecast, never owed until paid). `amountMinor` is its
   * principal still due.
   */
  installment?: {
    itemId: Uuid;
    sequence: number;
    count: number;
    expectedInterestMinor: number | null;
  } | null;
}

export interface Commitments {
  today: LocalDate;
  /** Every currency, overdue first, then by date. */
  rows: CommitmentRow[];
}

const KIND_ORDER: Record<CommitmentKind, number> = { waiting: 0, scheduled: 1, debt: 2 };

/** What is coming up, in every currency; the Home card keeps its own currency's rows. */
export async function commitmentsOf(deps: AppDeps, open: OpenProfile): Promise<Commitments> {
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const last = addDays(today, COMMITMENT_DAYS - 1);
  const rows: CommitmentRow[] = [];
  const upcoming = await upcomingOccurrences(deps, open, { days: COMMITMENT_DAYS });
  for (const p of upcoming.overdue) {
    if (p.currency === null) continue;
    rows.push({
      key: `waiting:${p.occurrence.id}`,
      kind: 'waiting',
      date: p.occurrence.scheduledDate,
      title: p.title,
      // Due today is waiting, not overdue; an earlier date is both.
      overdue: p.occurrence.scheduledDate < today,
      currency: p.currency,
      amountMinor: p.amountMinor,
      type: p.type,
      direction: null,
      ruleId: p.ruleId,
      occurrenceId: p.occurrence.id,
      debtId: null,
      crossCurrency: p.crossCurrency,
      installment: null,
    });
  }
  for (const item of upcoming.items) {
    if (item.currency === null) continue;
    rows.push({
      key: `scheduled:${item.ruleId}:${item.date}`,
      kind: 'scheduled',
      date: item.date,
      title: item.title,
      overdue: false,
      currency: item.currency,
      amountMinor: item.amountMinor,
      type: item.type,
      direction: null,
      ruleId: item.ruleId,
      occurrenceId: item.pending?.id ?? null,
      debtId: null,
      crossCurrency: item.crossCurrency,
      installment: null,
    });
  }
  const { session } = open;
  const [debts, settlements, people] = await Promise.all([
    session.debts.list(),
    session.debts.listSettlements(),
    session.people.list(),
  ]);
  const schedules = await schedulesByDebt(deps, open, { debts, settlements });
  rows.push(
    ...debtCommitmentRows(
      debtSummariesOf(debts, settlements, people, today),
      schedules,
      today,
      last,
    ),
  );
  const collator = new Intl.Collator(open.profile.locale);
  rows.sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      collator.compare(a.title, b.title),
  );
  return { today, rows };
}

/**
 * Debt rows due up to `last` or overdue (EP-056; S21, EP-057): a debt with a repayment schedule
 * gives its unpaid installments in place of its single due date (EP-038 PR B). Unsorted.
 */
export function debtCommitmentRows(
  summaries: readonly DebtSummary[],
  schedules: ReadonlyMap<Uuid, DebtSchedule>,
  today: LocalDate,
  last: LocalDate,
): CommitmentRow[] {
  const rows: CommitmentRow[] = [];
  for (const s of summaries) {
    const schedule = schedules.get(s.debt.id);
    if (schedule) {
      for (const row of schedule.rows) {
        if (row.remainingMinor <= 0 || row.status === 'closed' || row.item.dueDate > last) continue;
        rows.push({
          key: `installment:${row.item.id}`,
          kind: 'debt',
          date: row.item.dueDate,
          title: s.counterparty,
          overdue: row.item.dueDate < today,
          currency: s.debt.currency,
          amountMinor: row.remainingMinor,
          type: null,
          direction: s.debt.direction,
          ruleId: null,
          occurrenceId: null,
          debtId: s.debt.id,
          crossCurrency: false,
          installment: {
            itemId: row.item.id,
            sequence: schedule.rows.indexOf(row) + 1,
            count: schedule.rows.length,
            expectedInterestMinor: row.item.expectedInterestMinor,
          },
        });
      }
      continue;
    }
    const due = s.debt.dueDate;
    if (!OPEN_STATUSES.has(s.status) || due === null || due > last || s.outstandingMinor <= 0) {
      continue;
    }
    rows.push({
      key: `debt:${s.debt.id}`,
      kind: 'debt',
      date: due,
      title: s.counterparty,
      overdue: due < today,
      currency: s.debt.currency,
      amountMinor: s.outstandingMinor,
      type: null,
      direction: s.debt.direction,
      ruleId: null,
      occurrenceId: null,
      debtId: s.debt.id,
      crossCurrency: false,
      installment: null,
    });
  }
  return rows;
}
