import { PROFILE_SETTINGS_SCHEMA_VERSION, type ProfileSettings } from '@expense-planner/contracts';
import { profileSettingsId } from '@expense-planner/domain';
import type { LocalStore } from '../store.ts';
import type { RepositoryContext } from './context.ts';

export type ProfileSettingsChange = Partial<
  Pick<ProfileSettings, 'weekStart' | 'approachingPercent' | 'includeBalanceExcluded' | 'hijri'>
>;

/**
 * The profile settings that sync (EP-103, D8): one record per profile, with an id derived from
 * it, so two devices write one row; on a clash the newer change wins. A field never changed on a
 * device that syncs stays null, and each device keeps its own value for it. Nothing here posts.
 */
export class ProfileSettingsRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** The live record, or null while no setting has been changed since this update. */
  get(): Promise<ProfileSettings | null> {
    const id = profileSettingsId(this.ctx.ownerId);
    return this.store.transaction(async (tx) => {
      const found = await tx.get('profile_settings', id);
      return found && found.deletedAt === null && found.ownerId === this.ctx.ownerId ? found : null;
    });
  }

  /** Sets the given fields, keeping the others, in one write. */
  change(change: ProfileSettingsChange): Promise<ProfileSettings> {
    return this.store.transaction(async (tx) => {
      const id = profileSettingsId(this.ctx.ownerId);
      const existing = await tx.get('profile_settings', id);
      const live = existing && existing.deletedAt === null ? existing : null;
      const now = this.ctx.now();
      const next: ProfileSettings = {
        id,
        ownerId: this.ctx.ownerId,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        schemaVersion: PROFILE_SETTINGS_SCHEMA_VERSION,
        version: existing ? existing.version + 1 : 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        weekStart: live?.weekStart ?? null,
        approachingPercent: live?.approachingPercent ?? null,
        includeBalanceExcluded: live?.includeBalanceExcluded ?? null,
        hijri: live?.hijri ?? null,
        ...change,
      };
      await tx.put('profile_settings', next, existing ? existing.version : null);
      return next;
    });
  }
}
