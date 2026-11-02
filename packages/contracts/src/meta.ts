import { z } from 'zod';
import { UtcTimestampSchema, UuidSchema } from './primitives.ts';

/** Fields on every mutable persisted record (AGENTS.md). Sync state is added in EP-021. */
export const recordMeta = {
  id: UuidSchema,
  ownerId: UuidSchema,
  createdAt: UtcTimestampSchema,
  updatedAt: UtcTimestampSchema,
  schemaVersion: z.int().positive(),
  /** Optimistic-concurrency version; incremented on every change. */
  version: z.int().nonnegative(),
  /** Tombstone: set instead of deleting the row. */
  deletedAt: UtcTimestampSchema.nullable(),
  deviceId: UuidSchema,
};

/** Fields on immutable records such as ledger entries: no update, version or tombstone. */
export const immutableRecordMeta = {
  id: UuidSchema,
  ownerId: UuidSchema,
  createdAt: UtcTimestampSchema,
  schemaVersion: z.int().positive(),
  deviceId: UuidSchema,
};
