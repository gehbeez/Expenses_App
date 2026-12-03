// EP-038 PR B: repayment schedules (ADR-021, ADR-030; plan section 6). Pure and deterministic.
// A schedule only plans: nothing here posts, and nothing changes a balance, budget, report or the
// amount owed (D3). Paid, partly paid, due, overdue and upcoming are worked out from payments on
// each read, never stored (D5).
import type {
  Debt,
  DebtScheduleItem,
  DebtScheduleVersion,
  DebtSettlement,
  LocalDate,
  MinorAmount,
  ScheduleFrequency,
  Uuid,
} from '@expense-planner/contracts';
import { outstandingOf } from './debts.ts';
import { checkedAdd, checkedSubtract } from './money.ts';
import { addDays } from './recurrence.ts';
import { uuidV5 } from './uuidV5.ts';

/** Fixed namespace for schedule ids (UUID v5, the ADR-027 pattern). Never change it. */
const SCHEDULE_NAMESPACE = 'b1f4f2d5-1d8e-4e0a-9a52-3e0f5c3a7c41';

/** A version's id: the same on every device for the same debt and number (D13). */
export function scheduleVersionIdOf(debtId: Uuid, number: number): Uuid {
  return uuidV5(SCHEDULE_NAMESPACE, `version/${debtId}/${String(number)}`);
}

/** An item's id, from its version and place in it. */
export function scheduleItemIdOf(versionId: Uuid, sequence: number): Uuid {
  return uuidV5(SCHEDULE_NAMESPACE, `item/${versionId}/${String(sequence)}`);
}

/** An installment before it is saved: what the form and the generator produce. */
export interface PlannedItem {
  dueDate: LocalDate;
  expectedPrincipalMinor: MinorAmount;
  expectedInterestMinor: MinorAmount | null;
}

function parts(date: LocalDate): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return [y, m, d];
}

function dateOf(y: number, m: number, d: number): LocalDate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** `months` after `first`, on the first date's day, or the month's last day when it is shorter. */
function addMonthsKeepingDay(first: LocalDate, months: number): LocalDate {
  const [y, m, d] = parts(first);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return dateOf(year, month, Math.min(d, last));
}

/** The due date of the n-th installment (0 is the first), per D15 and ADR-016's month rule. */
export function scheduleDueDate(
  first: LocalDate,
  frequency: Exclude<ScheduleFrequency, 'custom'>,
  n: number,
): LocalDate {
  switch (frequency) {
    case 'weekly':
      return addDays(first, 7 * n);
    case 'biweekly':
      return addDays(first, 14 * n);
    case 'monthly':
      return addMonthsKeepingDay(first, n);
    case 'quarterly':
      return addMonthsKeepingDay(first, 3 * n);
  }
}

/**
 * Splits `totalMinor` over `count` installments: equal amounts, the last taking the rounding
 * difference in minor units (D17). Null when an installment would be zero.
 */
export function splitEvenly(totalMinor: MinorAmount, count: number): MinorAmount[] | null {
  if (!Number.isInteger(count) || count < 1 || totalMinor < count) return null;
  const each = Math.floor(totalMinor / count);
  const amounts = Array.from({ length: count }, () => each);
  amounts[count - 1] = checkedSubtract(totalMinor, each * (count - 1));
  return amounts;
}

export interface ScheduleRequest {
  firstDueDate: LocalDate;
  count: number;
  frequency: Exclude<ScheduleFrequency, 'custom'>;
  /** What the installments' principal adds up to. */
  totalMinor: MinorAmount;
  /** Expected interest per installment, as the user typed it (ADR-030), or null. */
  interestPerItemMinor: MinorAmount | null;
}

/** The installments of a new schedule, or null when they cannot be made (D15 to D17). */
export function generateSchedule(request: ScheduleRequest): PlannedItem[] | null {
  const amounts = splitEvenly(request.totalMinor, request.count);
  if (!amounts) return null;
  return amounts.map((amount, n) => ({
    dueDate: scheduleDueDate(request.firstDueDate, request.frequency, n),
    expectedPrincipalMinor: amount,
    expectedInterestMinor: request.interestPerItemMinor,
  }));
}

/** A complete version with its items in sequence order. */
export interface ScheduleVersionWithItems {
  version: DebtScheduleVersion;
  items: DebtScheduleItem[];
}

/**
 * A debt's versions with their items, oldest first. A version whose items have not all arrived
 * (a sync in progress) is left out, so a schedule is never read half made.
 */
export function completeVersions(
  versions: readonly DebtScheduleVersion[],
  items: readonly DebtScheduleItem[],
): ScheduleVersionWithItems[] {
  const byVersion = new Map<Uuid, DebtScheduleItem[]>();
  for (const item of items) {
    if (item.deletedAt !== null) continue;
    byVersion.set(item.versionId, [...(byVersion.get(item.versionId) ?? []), item]);
  }
  return versions
    .filter((v) => v.deletedAt === null && (byVersion.get(v.id)?.length ?? 0) === v.itemCount)
    .sort((a, b) => a.number - b.number)
    .map((version) => ({
      version,
      items: [...(byVersion.get(version.id) ?? [])].sort((a, b) => a.sequence - b.sequence),
    }));
}

const byDue = (a: { dueDate: LocalDate; sequence: number }, b: typeof a) =>
  a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.sequence - b.sequence;

/**
 * The schedule in force: each version keeps the earlier schedule's items due before its
 * effective date and replaces the rest with its own. Due date order.
 */
export function effectiveItems(versions: readonly ScheduleVersionWithItems[]): DebtScheduleItem[] {
  let current: DebtScheduleItem[] = [];
  for (const { version, items } of versions) {
    current = [...current.filter((i) => i.dueDate < version.effectiveDate), ...items];
  }
  return current.sort(byDue);
}

/** Principal repaid by active payments, the down payment left out (it precedes any schedule). */
export function scheduledRepaidOf(
  debt: Pick<Debt, 'id' | 'downPaymentSettlementId'>,
  settlements: Iterable<DebtSettlement>,
): MinorAmount {
  let total = 0;
  for (const s of settlements) {
    if (s.debtId !== debt.id || s.status !== 'posted' || s.id === debt.downPaymentSettlementId) {
      continue;
    }
    total = checkedAdd(total, s.principalMinor);
  }
  return total;
}

/** Fills `items` oldest first with `amount`, on top of what each already holds. */
function fill(items: readonly DebtScheduleItem[], paid: Map<Uuid, MinorAmount>, amount: number) {
  let left = amount;
  for (const item of [...items].sort(byDue)) {
    if (left <= 0) break;
    const room = item.expectedPrincipalMinor - (paid.get(item.id) ?? 0);
    if (room <= 0) continue;
    const take = Math.min(room, left);
    paid.set(item.id, checkedAdd(paid.get(item.id) ?? 0, take));
    left -= take;
  }
}

/**
 * What each item of the schedule in force holds of `repaid` (D5, D19, D20). For each version,
 * payments up to its `repaidBeforeMinor` count against the items it keeps from before, as they did
 * then; anything above that was already taken off what was owed when the version was made. Later
 * payments fill the kept items still unpaid, then the version's own, oldest first. Derived, never
 * stored: voiding a payment simply gives a smaller `repaid`.
 */
export function allocateRepaid(
  versions: readonly ScheduleVersionWithItems[],
  repaid: MinorAmount,
): Map<Uuid, MinorAmount> {
  const upTo = (k: number, amount: number): Map<Uuid, MinorAmount> => {
    const { version, items } = versions[k]!;
    const before = Math.min(amount, version.repaidBeforeMinor);
    const paid = new Map<Uuid, MinorAmount>();
    let kept: DebtScheduleItem[] = [];
    if (k > 0) {
      const earlier = upTo(k - 1, before);
      kept = effectiveItems(versions.slice(0, k)).filter((i) => i.dueDate < version.effectiveDate);
      for (const item of kept) {
        const value = earlier.get(item.id);
        if (value !== undefined) paid.set(item.id, value);
      }
    }
    fill([...kept, ...items], paid, amount - before);
    return paid;
  };
  return versions.length === 0 ? new Map<Uuid, MinorAmount>() : upTo(versions.length - 1, repaid);
}

export type ScheduleItemStatus = 'paid' | 'partlyPaid' | 'due' | 'overdue' | 'upcoming' | 'closed';

export interface ScheduleRow {
  item: DebtScheduleItem;
  paidMinor: MinorAmount;
  /** Expected principal not yet covered by payments. */
  remainingMinor: MinorAmount;
  status: ScheduleItemStatus;
}

export interface DebtSchedule {
  versions: ScheduleVersionWithItems[];
  rows: ScheduleRow[];
  /** Expected principal of the schedule in force, and expected interest of the unpaid items. */
  scheduledMinor: MinorAmount;
  remainingInterestMinor: MinorAmount;
  /**
   * The schedule no longer matches the amount owed (a charge, rebate, correction or a payment
   * from before it changed it): its unpaid items should be planned again (plan, section 6).
   */
  needsUpdate: boolean;
  /** The next item with something left, or null. */
  next: ScheduleRow | null;
  paidCount: number;
  remainingCount: number;
}

/**
 * A debt's schedule as of `today` in the profile's zone (ADR-030 overdue rule): items past their
 * due date and not fully covered are overdue. A settled, written-off or voided debt closes the
 * items still open. Null without a complete version.
 */
export function debtScheduleOf(
  debt: Debt,
  settlements: readonly DebtSettlement[],
  versions: readonly DebtScheduleVersion[],
  items: readonly DebtScheduleItem[],
  today: LocalDate,
): DebtSchedule | null {
  const complete = completeVersions(
    versions.filter((v) => v.debtId === debt.id),
    items.filter((i) => i.debtId === debt.id),
  );
  if (complete.length === 0) return null;
  const owed = outstandingOf(debt, settlements);
  const closed = debt.status !== 'posted' || debt.writeOff !== null || owed === 0;
  const paid = allocateRepaid(complete, scheduledRepaidOf(debt, settlements));
  let scheduled = 0;
  let remainingInterest = 0;
  let remainingTotal = 0;
  const rows = effectiveItems(complete).map((item): ScheduleRow => {
    const paidMinor = paid.get(item.id) ?? 0;
    const remainingMinor = item.expectedPrincipalMinor - paidMinor;
    scheduled = checkedAdd(scheduled, item.expectedPrincipalMinor);
    remainingTotal = checkedAdd(remainingTotal, remainingMinor);
    if (remainingMinor > 0 && !closed) {
      remainingInterest = checkedAdd(remainingInterest, item.expectedInterestMinor ?? 0);
    }
    const status: ScheduleItemStatus =
      remainingMinor === 0
        ? 'paid'
        : closed
          ? 'closed'
          : item.dueDate < today
            ? 'overdue'
            : paidMinor > 0
              ? 'partlyPaid'
              : item.dueDate === today
                ? 'due'
                : 'upcoming';
    return { item, paidMinor, remainingMinor, status };
  });
  const open = rows.filter((r) => r.remainingMinor > 0);
  return {
    versions: complete,
    rows,
    scheduledMinor: scheduled,
    remainingInterestMinor: remainingInterest,
    needsUpdate: !closed && remainingTotal !== owed,
    next: closed ? null : (open[0] ?? null),
    paidCount: rows.length - open.length,
    remainingCount: closed ? 0 : open.length,
  };
}

export type ScheduleProblem =
  | 'empty'
  | 'tooMany'
  | 'beforeEffective'
  | 'notAfterLatest'
  | 'pastEffective'
  | 'amounts'
  | 'doesNotAddUp'
  | 'closed';

/**
 * Checks a new version before it is saved (D3, D22): items on or after its effective date, in date
 * order, and adding up with the items it keeps to exactly what is owed now. A later version starts
 * today or later, and not before the latest one, so past items never change. Null when it is fine.
 */
export function checkNewVersion(
  debt: Debt,
  settlements: readonly DebtSettlement[],
  versions: readonly ScheduleVersionWithItems[],
  effectiveDate: LocalDate,
  planned: readonly PlannedItem[],
  today: LocalDate,
): ScheduleProblem | null {
  if (debt.status !== 'posted' || debt.writeOff !== null) return 'closed';
  if (planned.length === 0) return 'empty';
  if (planned.length > 600) return 'tooMany';
  const latest = versions.at(-1)?.version;
  if (latest) {
    if (effectiveDate < today) return 'pastEffective';
    // The same day is fine: the later version wins (effectiveItems goes by number).
    if (effectiveDate < latest.effectiveDate) return 'notAfterLatest';
  }
  let previous = '';
  for (const p of planned) {
    if (p.dueDate < effectiveDate) return 'beforeEffective';
    if (p.dueDate < previous) return 'beforeEffective';
    previous = p.dueDate;
    if (!Number.isSafeInteger(p.expectedPrincipalMinor) || p.expectedPrincipalMinor <= 0) {
      return 'amounts';
    }
    if (p.expectedInterestMinor !== null && p.expectedInterestMinor <= 0) return 'amounts';
  }
  return plannedTotalNeeded(debt, settlements, versions, effectiveDate) ===
    planned.reduce((sum, p) => checkedAdd(sum, p.expectedPrincipalMinor), 0)
    ? null
    : 'doesNotAddUp';
}

/**
 * What a new version from `effectiveDate` must plan: the amount owed now, less what the items it
 * keeps (due before that date) still expect.
 */
export function plannedTotalNeeded(
  debt: Debt,
  settlements: readonly DebtSettlement[],
  versions: readonly ScheduleVersionWithItems[],
  effectiveDate: LocalDate,
): MinorAmount {
  const owed = outstandingOf(debt, settlements);
  if (versions.length === 0) return owed;
  const repaid = scheduledRepaidOf(debt, settlements);
  const paid = allocateRepaid(versions, repaid);
  let keptRemaining = 0;
  for (const item of effectiveItems(versions)) {
    if (item.dueDate >= effectiveDate) continue;
    keptRemaining = checkedAdd(
      keptRemaining,
      item.expectedPrincipalMinor - (paid.get(item.id) ?? 0),
    );
  }
  return checkedSubtract(owed, keptRemaining);
}

/**
 * D4 "reduce later installments, same final date", and the new plan after a correction, charge
 * or rebate: from `today`, the schedule's remaining due dates are kept and what must be planned is
 * spread evenly over them (the last taking the rounding difference); expected interest stays.
 * Null when no due date is left from today, or the amount cannot be spread.
 */
export function respreadSchedule(
  debt: Debt,
  settlements: readonly DebtSettlement[],
  versions: readonly ScheduleVersionWithItems[],
  today: LocalDate,
): PlannedItem[] | null {
  const future = effectiveItems(versions).filter((i) => i.dueDate >= today);
  if (future.length === 0) return null;
  const amounts = splitEvenly(
    plannedTotalNeeded(debt, settlements, versions, today),
    future.length,
  );
  if (!amounts) return null;
  return future.map((item, n) => ({
    dueDate: item.dueDate,
    expectedPrincipalMinor: amounts[n]!,
    expectedInterestMinor: item.expectedInterestMinor,
  }));
}
