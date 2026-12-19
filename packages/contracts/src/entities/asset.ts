import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  LocalDateSchema,
  MinorAmountSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
  UuidSchema,
} from '../primitives.ts';
import { occurrence } from './occurrence.ts';
import { NoteSchema, TransactionStatusSchema } from './transaction.ts';

/** Schema version of new assets, valuations and ownership changes (EP-042 part 1). */
export const ASSET_SCHEMA_VERSION = 1;
export const ASSET_VALUATION_SCHEMA_VERSION = 1;
export const ASSET_OWNERSHIP_SCHEMA_VERSION = 1;

/** What kind of asset it is: a label only, with no rule of its own (Batch 12 plan, section 2). */
export const AssetKindSchema = z.enum(['vehicle', 'property', 'land', 'other']);

export const AssetNameSchema = z.string().trim().min(1).max(80);

/** A value is never negative: an asset worth nothing is 0 (ADR-023). */
export const AssetValueSchema = MinorAmountSchema.refine(
  (n) => n >= 0,
  'a value is never negative',
);

/** The user's share in basis points: 1 is 0.01%, 10,000 is 100% (ADR-023, Q2). */
export const OwnershipBasisPointsSchema = z.int().min(1).max(10_000);

/** How an asset left: sold for cash, or lost or written off with no cash (A1, A3). */
export const AssetDisposalKindSchema = z.enum(['sold', 'closed']);

/**
 * How an asset was sold or closed. A sale names the wallet and the `ASSET_SELL` movement of what
 * was received (ADR-019); a closing has neither. Proceeds are never income (A3).
 */
export const AssetDisposalSchema = z
  .strictObject({
    kind: AssetDisposalKindSchema,
    ...occurrence,
    walletId: UuidSchema.nullable(),
    movementId: UuidSchema.nullable(),
    proceedsMinor: PositiveMinorAmountSchema.nullable(),
    note: NoteSchema,
    recordedAt: UtcTimestampSchema,
  })
  .refine(
    (d) =>
      (d.kind === 'sold') === (d.movementId !== null) &&
      (d.movementId === null) === (d.walletId === null) &&
      (d.movementId === null) === (d.proceedsMinor === null),
    { message: 'a sale names its wallet, movement and proceeds, and only a sale' },
  );

/** A sale or closing that was undone ("reopen"), kept with when it was undone. */
export const PastAssetDisposalSchema = z.strictObject({
  kind: AssetDisposalKindSchema,
  ...occurrence,
  walletId: UuidSchema.nullable(),
  movementId: UuidSchema.nullable(),
  proceedsMinor: PositiveMinorAmountSchema.nullable(),
  note: NoteSchema,
  recordedAt: UtcTimestampSchema,
  reopenedAt: UtcTimestampSchema,
});

/**
 * An asset (EP-042 part 1; ADR-019, ADR-023). The record posts nothing itself: when it was bought
 * with cash, its `ASSET_BUY` movement does, and a sale's `ASSET_SELL`. Written only by the asset
 * ledger commands, so the asset and its cash stay in step. Its value is the latest valuation, or
 * `valueMinor` until there is one (A5); the user's share is worked out on read, never stored.
 * One currency per asset (A2). `status` is `void` once deleted (Q1).
 */
export const AssetSchema = z
  .strictObject({
    ...recordMeta,
    /** When it was acquired (ADR-005). */
    ...occurrence,
    name: AssetNameSchema,
    kind: AssetKindSchema,
    currency: CurrencyCodeSchema,
    /** Its value when acquired, in its currency (ADR-023: the full value, not the share). */
    valueMinor: AssetValueSchema,
    /** The user's share when acquired; later changes are `asset_ownership` rows. */
    ownershipBasisPoints: OwnershipBasisPointsSchema,
    /** Bought with cash: the wallet, the movement and what was paid (A4). Null otherwise. */
    walletId: UuidSchema.nullable(),
    movementId: UuidSchema.nullable(),
    paidMinor: PositiveMinorAmountSchema.nullable(),
    note: NoteSchema,
    disposal: AssetDisposalSchema.nullable(),
    pastDisposals: z.array(PastAssetDisposalSchema),
    status: TransactionStatusSchema,
  })
  .refine(
    (a) =>
      (a.movementId === null) === (a.walletId === null) &&
      (a.movementId === null) === (a.paidMinor === null),
    { message: 'a cash acquisition names its wallet, movement and amount paid, and only then' },
  );

/**
 * A manual, dated estimate of an asset's full value (A5). It posts nothing. Added or deleted,
 * never edited (Q2); earlier figures never change (ADR-023).
 */
export const AssetValuationSchema = z.strictObject({
  ...recordMeta,
  assetId: UuidSchema,
  date: LocalDateSchema,
  valueMinor: AssetValueSchema,
  note: z.string().trim().min(1).max(200).nullable(),
});

/** A dated change of the user's share (ADR-023). Posts nothing; added or deleted only (Q2). */
export const AssetOwnershipSchema = z.strictObject({
  ...recordMeta,
  assetId: UuidSchema,
  date: LocalDateSchema,
  basisPoints: OwnershipBasisPointsSchema,
  note: z.string().trim().min(1).max(200).nullable(),
});

export type AssetKind = z.infer<typeof AssetKindSchema>;
export type AssetDisposalKind = z.infer<typeof AssetDisposalKindSchema>;
export type AssetDisposal = z.infer<typeof AssetDisposalSchema>;
export type Asset = z.infer<typeof AssetSchema>;
export type AssetValuation = z.infer<typeof AssetValuationSchema>;
export type AssetOwnership = z.infer<typeof AssetOwnershipSchema>;
