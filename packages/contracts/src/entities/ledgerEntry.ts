import { z } from 'zod';
import { immutableRecordMeta } from '../meta.ts';
import { CurrencyCodeSchema, MinorAmountSchema, UuidSchema } from '../primitives.ts';
import { occurrence } from './occurrence.ts';

/** Why cash moved in a capital movement (ADR-019). Also the type of the movement's ledger entry. */
export const MOVEMENT_PURPOSES = [
  'DEBT_LEND',
  'DEBT_BORROW',
  'DEBT_REPAYMENT_IN',
  'DEBT_REPAYMENT_OUT',
  'ASSET_BUY',
  'ASSET_SELL',
  'HOLDING_BUY',
  'HOLDING_SELL',
] as const;
export const MovementPurposeSchema = z.enum(MOVEMENT_PURPOSES);

/** ADR-002 and ADR-019 entry types. Only POSTING and its reversal can reach income or expense. */
export const LedgerEntryTypeSchema = z.enum([
  'OPENING',
  'ADJUSTMENT',
  'POSTING',
  'REVERSAL',
  ...MOVEMENT_PURPOSES,
  'REFUND',
  /** ADR-049 (EP-113): a paid charge on money lent given back; cash out, income down. */
  'INCOME_RETURN',
]);
export const LedgerSourceTypeSchema = z.enum([
  'wallet',
  'transaction',
  'transfer',
  'movement',
  'refund',
]);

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

/**
 * A ledger entry as stored, possibly written by a newer app (ADR-018): types and extra fields
 * this app does not know are kept. Balances need only these fields, so they stay correct.
 * New local writes still use the strict LedgerEntrySchema.
 */
export const StoredLedgerEntrySchema = z.looseObject({
  ...immutableRecordMeta,
  ...occurrence,
  walletId: UuidSchema,
  deltaMinor: MinorAmountSchema,
  currency: z.string().min(1),
  entryType: z.string().min(1),
  sourceType: z.string().min(1),
  sourceId: UuidSchema,
  reversesEntryId: UuidSchema.nullable(),
  affectsBalance: z.boolean(),
  inReports: z.boolean(),
});

export type MovementPurpose = z.infer<typeof MovementPurposeSchema>;
export type LedgerEntryType = z.infer<typeof LedgerEntryTypeSchema>;
export type AdjustmentKind = z.infer<typeof AdjustmentKindSchema>;
export type LedgerSourceType = z.infer<typeof LedgerSourceTypeSchema>;
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;
