import {
  DASHBOARD_PREFERENCES_SCHEMA_VERSION,
  type DashboardPreferences,
  type FormFactor,
} from '@expense-planner/contracts';
import { dashboardPreferencesId } from '@expense-planner/domain';
import { StoreError, type LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

export type DashboardPreferencesInput = Pick<
  DashboardPreferences,
  'dashboardId' | 'formFactor' | 'sections' | 'defaultPeriod' | 'defaultCurrency'
> & { preferredDashboard?: string | null };

/**
 * Home preferences (EP-053, Batch 8). One record per dashboard and form factor, with an id
 * derived from the profile, dashboard and form factor (D4), as exchange rates have: setting them
 * again changes that record, and two devices never hold two. Nothing here posts.
 */
export class DashboardPreferencesRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** The live record, or null while the user has changed nothing. */
  get(dashboardId: string, formFactor: FormFactor): Promise<DashboardPreferences | null> {
    const id = dashboardPreferencesId(this.ctx.ownerId, dashboardId, formFactor);
    return this.store.transaction(async (tx) => {
      const found = await tx.get('dashboard_preferences', id);
      return found && found.deletedAt === null && found.ownerId === this.ctx.ownerId ? found : null;
    });
  }

  /**
   * Creates or changes the record. `expectedVersion` is the version the screen read, or null
   * when it read none; a mismatch is a VERSION_CONFLICT, as elsewhere.
   */
  set(
    input: DashboardPreferencesInput,
    expectedVersion: number | null,
  ): Promise<DashboardPreferences> {
    return this.store.transaction(async (tx) => {
      const id = dashboardPreferencesId(this.ctx.ownerId, input.dashboardId, input.formFactor);
      const existing = await tx.get('dashboard_preferences', id);
      const live = existing && existing.deletedAt === null ? existing : null;
      if ((live?.version ?? null) !== expectedVersion) {
        throw new StoreError('VERSION_CONFLICT', `dashboard preferences ${id} changed`);
      }
      const now = this.ctx.now();
      const next: DashboardPreferences = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        schemaVersion: DASHBOARD_PREFERENCES_SCHEMA_VERSION,
        version: existing ? existing.version + 1 : 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        dashboardId: input.dashboardId,
        formFactor: input.formFactor,
        sections: input.sections,
        defaultPeriod: input.defaultPeriod,
        defaultCurrency: input.defaultCurrency,
        // Left out while it is Home, so records written before F-15.16 keep their shape.
        ...(input.preferredDashboard ? { preferredDashboard: input.preferredDashboard } : {}),
      };
      await tx.put('dashboard_preferences', next, existing ? existing.version : null);
      return next;
    });
  }
}
