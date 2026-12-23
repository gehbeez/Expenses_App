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
/**
 * EP-042 part 2: an asset with a part sale, or a sale with gross proceeds and selling costs, is
 * stored at version 2, so an older app, which would read its share or sale without them, holds
 * it instead of changing it (ADR-018, ADR-051).
 */
export const ASSET_PART_SALE_SCHEMA_VERSION = 2;
/** EP-042 part 2: a co-owner's row (`personId`) is version 2, so an older app never reads it as yours. */
export const ASSET_CO_OWNER_SCHEMA_VERSION = 2;
export const ASSET_EVENT_SCHEMA_VERSION = 1;
/**
 * EP-117 (ADR-054): an asset bought with a loan or in installments is stored at version 3, so an
 * older app, which would read its cost without the financed part, holds it (ADR-051).
 */
export const ASSET_FINANCED_SCHEMA_VERSION = 3;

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

/** A share that may be zero: a co-owner's row of 0 ends their share (ADR-029). */
export const ShareBasisPointsSchema = z.int().min(0).max(10_000);

/**
 * Optional straight-line depreciation (ADR-029): from `startDate`, the value falls evenly by whole
 * months from the value at acquisition to `residualMinor` over `lifeMonths`. Posts nothing.
 */
export const AssetDepreciationSchema = z.strictObject({
  method: z.literal('straightLine'),
  startDate: LocalDateSchema,
  lifeMonths: z.int().min(1).max(1200),
  residualMinor: AssetValueSchema,
});

/** Gross proceeds and selling costs of a sale; the movement is the net (ADR-029, F2). */
const saleAmounts = {
  grossMinor: PositiveMinorAmountSchema.optional(),
  sellingCostsMinor: AssetValueSchema.optional(),
};

function saleAmountsAddUp(d: {
  proceedsMinor: number | null;
  grossMinor?: number | undefined;
  sellingCostsMinor?: number | undefined;
}): boolean {
  if (d.grossMinor === undefined && d.sellingCostsMinor === undefined) return true;
  return (
    d.grossMinor !== undefined &&
    d.sellingCostsMinor !== undefined &&
    d.proceedsMinor !== null &&
    d.grossMinor - d.sellingCostsMinor === d.proceedsMinor
  );
}

/**
 * A sale of part of the user's share (ADR-029): an `ASSET_SELL` of the net proceeds, never income.
 * `heldBasisPoints` is the share as the device saw it just before. Undone, it stays with `undoneAt`.
 */
export const AssetPartSaleSchema = z
  .strictObject({
    id: UuidSchema,
    ...occurrence,
    basisPointsSold: z.int().min(1).max(9_999),
    heldBasisPoints: z.int().min(2).max(10_000),
    walletId: UuidSchema,
    movementId: UuidSchema,
    grossMinor: PositiveMinorAmountSchema,
    sellingCostsMinor: AssetValueSchema,
    proceedsMinor: PositiveMinorAmountSchema,
    note: NoteSchema,
    recordedAt: UtcTimestampSchema,
    undoneAt: UtcTimestampSchema.nullable(),
  })
  .refine((s) => s.basisPointsSold < s.heldBasisPoints, {
    message: 'a part sale leaves part of the share',
  })
  .refine((s) => s.grossMinor - s.sellingCostsMinor === s.proceedsMinor, {
    message: 'net proceeds are gross proceeds less selling costs',
  });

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
    ...saleAmounts,
    note: NoteSchema,
    recordedAt: UtcTimestampSchema,
  })
  .refine(saleAmountsAddUp, { message: 'net proceeds are gross proceeds less selling costs' })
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
  ...saleAmounts,
  note: NoteSchema,
  recordedAt: UtcTimestampSchema,
  reopenedAt: UtcTimestampSchema,
});

/**
 * EP-117 (ADR-054): the debt that financed an asset and the principal it financed, after any price
 * correction. The acquisition cost is the cash paid (`paidMinor`, or 0) plus this principal.
 */
export const AssetFinancingSchema = z.strictObject({
  debtId: UuidSchema,
  principalMinor: PositiveMinorAmountSchema,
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
    /** The whole asset's price, as entered (ADR-029); optional, posts nothing. */
    totalCostMinor: PositiveMinorAmountSchema.nullable().optional(),
    /**
     * The user's known cost of an asset owned or received without cash (ADR-029): a positive
     * amount or an explicit 0. Absent or null is unknown. Never with a cash acquisition.
     */
    historicalCostMinor: AssetValueSchema.nullable().optional(),
    depreciation: AssetDepreciationSchema.nullable().optional(),
    /** Sales of part of the user's share, oldest first; undone ones kept (ADR-029). */
    partSales: z.array(AssetPartSaleSchema).optional(),
    /** EP-117 (ADR-054): bought with a loan or in installments; absent otherwise. */
    financing: AssetFinancingSchema.optional(),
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
  )
  .refine((a) => a.movementId === null || (a.historicalCostMinor ?? null) === null, {
    message: 'a historical cost is only for an asset acquired without cash',
  })
  .refine((a) => a.financing === undefined || (a.historicalCostMinor ?? null) === null, {
    message: 'a financed asset has a known cost, never a historical one',
  })
  .refine((a) => !a.depreciation || a.depreciation.residualMinor <= a.valueMinor, {
    message: 'the residual value is at most the value when acquired',
  });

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
export const AssetOwnershipSchema = z
  .strictObject({
    ...recordMeta,
    assetId: UuidSchema,
    date: LocalDateSchema,
    basisPoints: ShareBasisPointsSchema,
    /** A co-owner's row (ADR-029); absent or null is the user's own share. */
    personId: UuidSchema.nullable().optional(),
    note: z.string().trim().min(1).max(200).nullable(),
  })
  .refine((o) => (o.personId ?? null) !== null || o.basisPoints >= 1, {
    message: "the user's own share is at least 0.01%",
  });

/**
 * A dated damage or incident record (ADR-029). Posts nothing and changes no valuation by itself;
 * repairs are expenses linked to the asset. Added or deleted.
 */
export const AssetEventSchema = z.strictObject({
  ...recordMeta,
  assetId: UuidSchema,
  date: LocalDateSchema,
  kind: z.literal('damage'),
  description: z.string().trim().min(1).max(120),
  note: z.string().trim().min(1).max(500).nullable(),
});

export type AssetKind = z.infer<typeof AssetKindSchema>;
export type AssetDisposalKind = z.infer<typeof AssetDisposalKindSchema>;
export type AssetDisposal = z.infer<typeof AssetDisposalSchema>;
export type Asset = z.infer<typeof AssetSchema>;
export type AssetValuation = z.infer<typeof AssetValuationSchema>;
export type AssetOwnership = z.infer<typeof AssetOwnershipSchema>;
export type AssetDepreciation = z.infer<typeof AssetDepreciationSchema>;
export type AssetPartSale = z.infer<typeof AssetPartSaleSchema>;
export type AssetEvent = z.infer<typeof AssetEventSchema>;
export type AssetFinancing = z.infer<typeof AssetFinancingSchema>;
