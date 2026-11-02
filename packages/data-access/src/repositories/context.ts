import type { UtcTimestamp, Uuid } from '@expense-planner/contracts';
import type { IdGenerator } from '@expense-planner/domain';

/** Who is writing, from which device, and where IDs and timestamps come from. */
export interface RepositoryContext {
  ownerId: Uuid;
  deviceId: Uuid;
  ids: IdGenerator;
  now: () => UtcTimestamp;
}

/** Record schema version written by EP-007 repositories for wallets and categories. */
export const RECORD_SCHEMA_VERSION = 2;

/** Sort key: sortOrder first, then id, so equal positions stay stable. */
export function bySortOrder<T extends { sortOrder: number; id: string }>(a: T, b: T): number {
  return a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
