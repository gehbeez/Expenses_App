// EP-038 PR B: repayment schedule use cases (ADR-021, ADR-030; plan section 6). A schedule only
// plans: saving one posts nothing and changes no balance, budget, report or amount owed (D3). The
// screens that use these come with PR C.
import type {
  Debt,
  DebtSettlement,
  LocalDate,
  ScheduleFrequency,
  ScheduleReason,
  Uuid,
} from '@expense-planner/contracts';
import {
  checkNewVersion,
  completeVersions,
  debtScheduleOf,
  generateSchedule,
  localDateOf,
  plannedTotalNeeded,
  respreadSchedule,
  scheduledRepaidOf,
  scheduleVersionIdOf,
  type DebtSchedule,
  type PlannedItem,
  type ScheduleProblem,
  type ScheduleRequest,
  type ScheduleVersionWithItems,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';

const CHANGED = ['debts'] as const;

/** Why a schedule was not saved; the screens show a message for each. */
export type ScheduleIssue = ScheduleProblem | 'noDates' | 'conflict' | 'notFound';

export class ScheduleError extends Error {
  constructor(
    readonly issue: ScheduleIssue,
    message: string,
  ) {
    super(message);
    this.name = 'ScheduleError';
  }
}

/** Every debt's schedule as of today, for debts that have one. */
export async function schedulesByDebt(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  input?: { debts: readonly Debt[]; settlements: readonly DebtSettlement[] },
): Promise<Map<Uuid, DebtSchedule>> {
  const { versions, items } = await session.debtSchedules.listAll();
  const out = new Map<Uuid, DebtSchedule>();
  if (versions.length === 0) return out;
  const debts = input?.debts ?? (await session.debts.list());
  const settlements = input?.settlements ?? (await session.debts.listSettlements());
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  for (const debt of debts) {
    if (!versions.some((v) => v.debtId === debt.id)) continue;
    const schedule = debtScheduleOf(
      debt,
      settlements.filter((s) => s.debtId === debt.id),
      versions,
      items,
      today,
    );
    if (schedule) out.set(debt.id, schedule);
  }
  return out;
}

/**
 * What a schedule form starts from, read once when it opens so a retried save writes the same
 * version (as `paymentEditor`): the debt, its payments, its versions, today, the next version's
 * number and what a version from today must plan.
 */
export interface ScheduleEditor {
  debt: Debt;
  settlements: DebtSettlement[];
  versions: ScheduleVersionWithItems[];
  today: LocalDate;
  number: number;
  /** A first version takes the debt's date; a later one starts today (D22). */
  effectiveDate: LocalDate;
  neededMinor: number;
}

export async function scheduleEditor(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  debtId: Uuid,
): Promise<ScheduleEditor | null> {
  const debt = await session.debts.get(debtId);
  if (!debt || debt.status !== 'posted' || debt.writeOff !== null) return null;
  const settlements = await session.debts.settlementsOf(debt.id);
  const { versions, items } = await session.debtSchedules.listFor(debt.id);
  const complete = completeVersions(versions, items);
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const effectiveDate = complete.length === 0 ? debt.occurredLocalDate : today;
  const neededMinor = plannedTotalNeeded(debt, settlements, complete, effectiveDate);
  if (neededMinor <= 0) return null;
  return {
    debt,
    settlements,
    versions: complete,
    today,
    number: Math.max(0, ...versions.map((v) => v.number)) + 1,
    effectiveDate,
    neededMinor,
  };
}

/** Installments laid out by frequency for what the editor must plan (D15 to D17). */
export function previewSchedule(
  editor: ScheduleEditor,
  request: Omit<ScheduleRequest, 'totalMinor'>,
): PlannedItem[] | null {
  return generateSchedule({ ...request, totalMinor: editor.neededMinor });
}

/**
 * Saves a version after checking it adds up to what is owed (D3) and leaves past items as they
 * were (D22). Saving the same version again (a retry) returns it; a different version with the
 * same number from another device is a conflict.
 */
export async function saveSchedule(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: ScheduleEditor,
  input: { frequency: ScheduleFrequency; reason: ScheduleReason; items: readonly PlannedItem[] },
): Promise<void> {
  const problem = checkNewVersion(
    editor.debt,
    editor.settlements,
    editor.versions,
    editor.effectiveDate,
    input.items,
    editor.today,
  );
  if (problem) throw new ScheduleError(problem, `schedule: ${problem}`);
  try {
    await session.debtSchedules.saveVersion({
      debtId: editor.debt.id,
      number: editor.number,
      effectiveDate: editor.effectiveDate,
      frequency: input.frequency,
      reason: input.reason,
      repaidBeforeMinor: scheduledRepaidOf(editor.debt, editor.settlements),
      items: input.items,
    });
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
    if (code !== 'VERSION_CONFLICT') throw error;
    const id = scheduleVersionIdOf(editor.debt.id, editor.number);
    const { versions, items } = await session.debtSchedules.listFor(editor.debt.id);
    const saved = completeVersions(versions, items).find((v) => v.version.id === id);
    const same =
      saved !== undefined &&
      saved.version.effectiveDate === editor.effectiveDate &&
      saved.items.length === input.items.length &&
      saved.items.every(
        (item, n) =>
          item.dueDate === input.items[n]?.dueDate &&
          item.expectedPrincipalMinor === input.items[n]?.expectedPrincipalMinor &&
          item.expectedInterestMinor === input.items[n]?.expectedInterestMinor,
      );
    if (!same) throw new ScheduleError('conflict', 'another version was saved meanwhile');
  }
  deps.events.emit(CHANGED);
}

/**
 * D4 "reduce later installments, same final date", and the new plan after a correction, charge
 * or rebate: the remaining due dates kept, what is owed spread over them. Returns the items it
 * would save, for the confirmation, without saving.
 */
export function respreadPreview(editor: ScheduleEditor): PlannedItem[] | null {
  if (editor.versions.length === 0) return null;
  return respreadSchedule(editor.debt, editor.settlements, editor.versions, editor.today);
}

export async function respreadAndSave(
  deps: AppDeps,
  open: OpenProfile,
  editor: ScheduleEditor,
  reason: Exclude<ScheduleReason, 'created'>,
): Promise<void> {
  const items = respreadPreview(editor);
  if (!items) throw new ScheduleError('noDates', 'no due date is left from today');
  const latest = editor.versions.at(-1)?.version.frequency ?? 'custom';
  await saveSchedule(deps, open, editor, { frequency: latest, reason, items });
}
