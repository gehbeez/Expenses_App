import { z } from 'zod';
import { immutableRecordMeta } from '../meta.ts';
import { CurrencyCodeSchema, MinorAmountSchema, UuidSchema } from '../primitives.ts';
import { occurrence } from './occurrence.ts';

/** ADR-002 entry types. OPENING and ADJUSTMENT are excluded from income/expense reports. */
export const LedgerEntryTypeSchema = z.enum(['OPENING', 'ADJUSTMENT', 'POSTING', 'REVERSAL']);
export const LedgerSourceTypeSchema = z.enum(['wallet', 'transaction', 'transfer']);

/**
 * Why an ADJUSTMENT was posted (EP-009): `reconcile` when the user entered the real balance,
 * `openingCorrection` when the user changed the opening balance. Entries written before
 * EP-009 have no kind and count as `reconcile`.
 */
export const AdjustmentKindSchema = z.enum(['reconcile', 'openingCorrection']);

/**
 * One signed wallet movement. Immutable once committed: corrections are new REVERSAL
 * entries. A wallet balance is the sum of its balance-affecting entries.
 */
export const LedgerEntrySchema = z
  .strictObject({
    ...immutableRecordMeta,
    ...occurrence,
    walletId: UuidSchema,
    deltaMinor: MinorAmountSchema,
    currency: CurrencyCodeSchema,
    entryType: LedgerEntryTypeSchema,
    sourceType: LedgerSourceTypeSchema,
    sourceId: UuidSchema,
    reversesEntryId: UuidSchema.nullable(),
    affectsBalance: z.boolean(),
    inReports: z.boolean(),
    adjustmentKind: AdjustmentKindSchema.optional(),
  })
  .refine((e) => (e.entryType === 'REVERSAL') === (e.reversesEntryId !== null), {
    message: 'reversesEntryId is required for REVERSAL entries and only for them',
    path: ['reversesEntryId'],
  })
  .refine((e) => !['OPENING', 'ADJUSTMENT'].includes(e.entryType) || e.sourceType === 'wallet', {
    message: 'OPENING and ADJUSTMENT entries belong to a wallet',
    path: ['sourceType'],
  })
  .refine((e) => e.adjustmentKind === undefined || e.entryType === 'ADJUSTMENT', {
    message: 'only ADJUSTMENT entries have an adjustment kind',
    path: ['adjustmentKind'],
  });

export type LedgerEntryType = z.infer<typeof LedgerEntryTypeSchema>;
export type AdjustmentKind = z.infer<typeof AdjustmentKindSchema>;
export type LedgerSourceType = z.infer<typeof LedgerSourceTypeSchema>;
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;
