import { z } from 'zod';
import { immutableRecordMeta } from '../meta.ts';
import { UuidSchema } from '../primitives.ts';
import { NoteSchema, PrioritySchema } from './transaction.ts';

/** The values changed fields held before the edit. The keys name the changed fields. */
export const EarlierValuesSchema = z.strictObject({
  categoryId: UuidSchema.nullable().optional(),
  note: NoteSchema.optional(),
  priority: PrioritySchema.nullable().optional(),
});

/**
 * One category or metadata change to a record (OD-40). Append-only, like ledger entries, and with
 * no effect on money. A save that changes nothing adds no row.
 */
export const RecordRevisionSchema = z.strictObject({
  ...immutableRecordMeta,
  recordType: z.enum(['transaction', 'transfer']),
  recordId: UuidSchema,
  /** The record's version after this change. */
  version: z.int().positive(),
  earlier: EarlierValuesSchema,
});

export type EarlierValues = z.infer<typeof EarlierValuesSchema>;
export type RecordRevision = z.infer<typeof RecordRevisionSchema>;
