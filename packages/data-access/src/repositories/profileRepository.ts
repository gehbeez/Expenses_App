import {
  PROFILE_SCHEMA_VERSION,
  type CurrencyCode,
  type IanaTimeZone,
  type Locale,
  type Profile,
} from '@expense-planner/contracts';
import { StoreError, type LocalStore } from '../store.ts';
import { seedDefaultCategoriesIn, seedStarterSubcategoriesIn } from './categoryRepository.ts';
import type { RepositoryContext } from './context.ts';

export interface NewProfile {
  name: string | null;
  locale: Locale;
  baseCurrency: CurrencyCode;
  timeZone: IanaTimeZone;
}

export type ProfileChanges = Partial<NewProfile>;

/**
 * The local profile (S01) of this database. Its id is the owner id of every record in the
 * database (blueprint §31: an anonymous local profile uses its local id).
 */
export class ProfileRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ctx: RepositoryContext,
  ) {}

  async get(): Promise<Profile | null> {
    const profile = await this.store.transaction((tx) => tx.get('profile', this.ctx.ownerId));
    return profile && profile.deletedAt === null ? profile : null;
  }

  /**
   * Creates the profile and the built-in categories in one transaction. Running it again
   * returns the existing profile and writes nothing, so an interrupted onboarding can retry.
   */
  createWithDefaults(input: NewProfile): Promise<{ profile: Profile; created: boolean }> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('profile', this.ctx.ownerId);
      if (existing) return { profile: existing, created: false };
      const now = this.ctx.now();
      const profile: Profile = {
        id: this.ctx.ownerId,
        ownerId: this.ctx.ownerId,
        createdAt: now,
        updatedAt: now,
        schemaVersion: PROFILE_SCHEMA_VERSION,
        version: 0,
        deletedAt: null,
        deviceId: this.ctx.deviceId,
        name: input.name === null ? null : input.name.trim(),
        locale: input.locale,
        baseCurrency: input.baseCurrency,
        timeZone: input.timeZone,
      };
      await tx.put('profile', profile, null);
      await seedDefaultCategoriesIn(tx, this.ctx);
      await seedStarterSubcategoriesIn(tx, this.ctx);
      return { profile, created: true };
    });
  }

  update(changes: ProfileChanges, expectedVersion: number): Promise<Profile> {
    return this.store.transaction(async (tx) => {
      const current = await tx.get('profile', this.ctx.ownerId);
      if (!current || current.deletedAt !== null) {
        throw new StoreError('NOT_FOUND', `profile ${this.ctx.ownerId} not found`);
      }
      const next: Profile = {
        ...current,
        ...changes,
        ...(changes.name === undefined
          ? {}
          : { name: changes.name === null ? null : changes.name.trim() }),
        updatedAt: this.ctx.now(),
        version: current.version + 1,
        deviceId: this.ctx.deviceId,
      };
      await tx.put('profile', next, expectedVersion);
      return next;
    });
  }
}
