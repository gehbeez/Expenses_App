import {
  DEBT_SCHEDULE_SCHEMA_VERSION,
  type DebtScheduleItem,
  type DebtScheduleVersion,
  type ScheduleFrequency,
  type ScheduleReason,
  type Uuid,
} from '@expense-planner/contracts';
import { scheduleItemIdOf, scheduleVersionIdOf, type PlannedItem } from '@expense-planner/domain';
import { StoreError, readAll, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

export interface ScheduleVersionInput {
  debtId: Uuid;
  /** One more than the debt's latest version. */
  number: number;
  effectiveDate: string;
  frequency: ScheduleFrequency;
  reason: ScheduleReason;
  repaidBeforeMinor: number;
  items: readonly PlannedItem[];
}

/**
 * Repayment schedules (EP-038 PR B; ADR-021, ADR-030). A version and its items are written in one
 * transaction and never changed afterwards (D22); ids are derived from the debt, the version's
 * number and each item's place (D13), so the same version made on two devices is one set of rows.
 * Nothing here posts. The application checks a version against the debt before saving it.
 */
export class DebtScheduleRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Every version and item of the profile, tombstones left out. */
  listAll(): Promise<{ versions: DebtScheduleVersion[]; items: DebtScheduleItem[] }> {
    return this.store.transaction(async (tx) => ({
      versions: (await readAll(tx, 'debt_schedule_versions', this.ctx.ownerId)).filter(
        (v) => v.deletedAt === null,
      ),
      items: (await readAll(tx, 'debt_schedule_items', this.ctx.ownerId)).filter(
        (i) => i.deletedAt === null,
      ),
    }));
  }

  /** One debt's versions and items. */
  async listFor(
    debtId: Uuid,
  ): Promise<{ versions: DebtScheduleVersion[]; items: DebtScheduleItem[] }> {
    const all = await this.listAll();
    return {
      versions: all.versions.filter((v) => v.debtId === debtId),
      items: all.items.filter((i) => i.debtId === debtId),
    };
  }

  /** Saves a new version with its items. A version that already exists is a VERSION_CONFLICT. */
  saveVersion(input: ScheduleVersionInput): Promise<DebtScheduleVersion> {
    return this.store.transaction(async (tx) => {
      const debt = await tx.get('debts', input.debtId);
      if (!debt || debt.ownerId !== this.ctx.ownerId || debt.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `debt ${input.debtId} not found`);
      }
      const id = scheduleVersionIdOf(input.debtId, input.number);
      if (await tx.get('debt_schedule_versions', id)) {
        throw new StoreError('VERSION_CONFLICT', `schedule version ${id} exists`);
      }
      const now = this.ctx.now();
      const meta = (recordId: Uuid) => ({
        id: recordId,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: DEBT_SCHEDULE_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
      });
      const version: DebtScheduleVersion = {
        ...meta(id),
        debtId: input.debtId,
        number: input.number,
        effectiveDate: input.effectiveDate,
        frequency: input.frequency,
        reason: input.reason,
        itemCount: input.items.length,
        repaidBeforeMinor: input.repaidBeforeMinor,
      };
      await tx.put('debt_schedule_versions', version, null);
      for (const [n, planned] of input.items.entries()) {
        const item: DebtScheduleItem = {
          ...meta(scheduleItemIdOf(id, n + 1)),
          debtId: input.debtId,
          versionId: id,
          sequence: n + 1,
          dueDate: planned.dueDate,
          expectedPrincipalMinor: planned.expectedPrincipalMinor,
          expectedInterestMinor: planned.expectedInterestMinor,
        };
        await tx.put('debt_schedule_items', item, null);
      }
      return version;
    });
  }
}
