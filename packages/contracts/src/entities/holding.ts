import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  DecimalRateSchema,
  LocalDateSchema,
  MinorAmountSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
  UuidSchema,
} from '../primitives.ts';
import { occurrence } from './occurrence.ts';
import { NoteSchema, TransactionStatusSchema } from './transaction.ts';

// Gold holdings (EP-043, Batch 13 PR C; ADR-023, ADR-031). A holding is one form and purity of
// gold in one cost currency. Its trades move cash only as `HOLDING_BUY` and `HOLDING_SELL`
// movements, written with the trade by the holding ledger commands; quantities, cost and gains are
// worked out on read and never stored. Prices are manual and post nothing.

export const HOLDING_SCHEMA_VERSION = 1;
export const HOLDING_TRADE_SCHEMA_VERSION = 1;
export const HOLDING_PRICE_SCHEMA_VERSION = 1;

/** How the gold is held: a label for the holding, fixed at its first purchase (ADR-031). */
export const GoldFormSchema = z.enum(['bar', 'coin', 'jewellery', 'other']);

/**
 * Fineness in thousandths, normalized: no leading zeros, no trailing zeros after the point, at most
 * two decimals, above 0 and at most 1000 (for example "999.9", "995", "916.67").
 */
export const FinenessSchema = z
  .string()
  .regex(/^(?:[1-9]\d{0,2}|1000)(?:\.\d{0,1}[1-9])?$/, 'expected a fineness such as 999.9')
  .refine((s) => Number(s) > 0 && Number(s) <= 1000, 'a fineness is above 0 and at most 1000');

/**
 * Purity: a whole karat (1 to 24) or a fineness. Karat and fineness are never converted into each
 * other (ADR-031), so 24 karat and 999.9 are different purities.
 */
export const GoldPuritySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('karat'), karat: z.int().min(1).max(24) }),
  z.strictObject({ kind: z.literal('fineness'), fineness: FinenessSchema }),
]);

/** Weight units, converted exactly to grams at entry (ADR-031). */
export const WeightUnitSchema = z.enum(['g', 'kg', 'ozt', 'tola']);

/**
 * A weight in grams as a decimal string, at most 7 decimals, normalized (no trailing zeros, no
 * leading zeros) and above zero. Worked out with BigInt in units of 0.0000001 g, never floats.
 */
export const GramsSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{0,6}[1-9])?$/, 'expected grams such as 31.1034768')
  .refine((s) => /[1-9]/.test(s), 'a weight is above zero');

/** A weight as the user typed it, kept beside the grams (ADR-031). */
export const EnteredWeightSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,7})?$/, 'expected a weight such as 1.5')
  .refine((s) => /[1-9]/.test(s), 'a weight is above zero');

export const HoldingNameSchema = z.string().trim().min(1).max(80);

/**
 * A gold holding (ADR-031): one form and purity, in one cost currency, all fixed at its first
 * purchase. Written only by the holding ledger commands. `status` is `void` once deleted, which is
 * allowed only while it has no live trade (Q3). Sold out is shown, never stored.
 */
export const HoldingSchema = z.strictObject({
  ...recordMeta,
  kind: z.literal('gold'),
  name: HoldingNameSchema.nullable(),
  form: GoldFormSchema,
  purity: GoldPuritySchema,
  /** The cost currency (ADR-023): cost, proceeds and gains are only ever in it. */
  currency: CurrencyCodeSchema,
  note: NoteSchema,
  status: TransactionStatusSchema,
});

/**
 * The conversion of a trade made from a wallet in another currency (ADR-023, Q4): the amount in
 * the holding's cost currency, with the rate and its date as the user confirmed them. The rate is
 * cost-currency units per one wallet-currency unit, and may be absent when the user typed the
 * converted amount instead. Stored as entered; never worked out again from a later rate.
 */
export const TradeConversionSchema = z.strictObject({
  rate: DecimalRateSchema.nullable(),
  rateDate: LocalDateSchema,
  convertedMinor: PositiveMinorAmountSchema,
});

/** What a purchase cost, in the wallet's currency; their total is the movement (ADR-031). */
export const PurchaseAmountsSchema = z.strictObject({
  priceMinor: PositiveMinorAmountSchema,
  makingChargesMinor: MinorAmountSchema.refine((n) => n >= 0),
  taxMinor: MinorAmountSchema.refine((n) => n >= 0),
  feesMinor: MinorAmountSchema.refine((n) => n >= 0),
});

/** What a sale fetched, in the wallet's currency; gross less costs is the movement (ADR-031). */
export const SaleAmountsSchema = z.strictObject({
  grossMinor: PositiveMinorAmountSchema,
  sellingCostsMinor: MinorAmountSchema.refine((n) => n >= 0),
});

/**
 * One purchase or sale of a holding (ADR-031). Its cash is the movement it names, in the wallet's
 * currency: a `HOLDING_BUY` of the purchase total, or a `HOLDING_SELL` of the net proceeds, never
 * income or expense. Corrected only by voiding it (Q3); a voided trade is kept.
 */
export const HoldingTradeSchema = z
  .strictObject({
    ...recordMeta,
    ...occurrence,
    holdingId: UuidSchema,
    side: z.enum(['buy', 'sell']),
    /** The weight in grams, converted once at entry. */
    grams: GramsSchema,
    enteredWeight: EnteredWeightSchema,
    enteredUnit: WeightUnitSchema,
    walletId: UuidSchema,
    movementId: UuidSchema,
    /** The movement's amount, in the wallet's currency. */
    amountMinor: PositiveMinorAmountSchema,
    purchase: PurchaseAmountsSchema.nullable(),
    sale: SaleAmountsSchema.nullable(),
    /** Null when the wallet is in the cost currency. */
    conversion: TradeConversionSchema.nullable(),
    note: NoteSchema,
    status: TransactionStatusSchema,
  })
  .refine(
    (t) =>
      (t.side === 'buy') === (t.purchase !== null) && (t.purchase === null) === (t.sale !== null),
    {
      message: 'a purchase records its purchase amounts, a sale its sale amounts',
    },
  )
  .refine(
    (t) =>
      t.purchase === null ||
      t.purchase.priceMinor +
        t.purchase.makingChargesMinor +
        t.purchase.taxMinor +
        t.purchase.feesMinor ===
        t.amountMinor,
    { message: 'a purchase moves its price, charges, tax and fees together' },
  )
  .refine(
    (t) => t.sale === null || t.sale.grossMinor - t.sale.sellingCostsMinor === t.amountMinor,
    {
      message: 'a sale moves its gross proceeds less selling costs',
    },
  );

/**
 * A manual gold price (ADR-031): per unit of weight as entered, for one form and purity, in one
 * currency, on a date. Posts nothing; added or deleted, never edited. A holding is valued only by
 * a price of its own form, purity and cost currency (no substitution, no feed).
 */
export const HoldingPriceSchema = z.strictObject({
  ...recordMeta,
  kind: z.literal('gold'),
  form: GoldFormSchema,
  purity: GoldPuritySchema,
  unit: WeightUnitSchema,
  currency: CurrencyCodeSchema,
  priceMinor: PositiveMinorAmountSchema,
  date: LocalDateSchema,
  note: z.string().trim().min(1).max(200).nullable(),
});

/**
 * One period of investment tracking on a bank or other wallet (ADR-031, Q1 and Q2). The cost
 * currency is the base currency when tracking starts, fixed for the period. The opening balance's
 * cost is a positive amount, an explicit 0, or null when unknown, which is never read as 0. Ending
 * a period keeps it; a later start is a new period, never combined with an earlier one.
 */
export const InvestmentPeriodSchema = z
  .strictObject({
    id: UuidSchema,
    startedAt: UtcTimestampSchema,
    endedAt: UtcTimestampSchema.nullable(),
    costCurrency: CurrencyCodeSchema,
    openingCostMinor: MinorAmountSchema.refine((n) => n >= 0).nullable(),
  })
  .refine((p) => p.endedAt === null || p.endedAt > p.startedAt, {
    message: 'a period ends after it starts',
  });

export type GoldForm = z.infer<typeof GoldFormSchema>;
export type GoldPurity = z.infer<typeof GoldPuritySchema>;
export type WeightUnit = z.infer<typeof WeightUnitSchema>;
export type Holding = z.infer<typeof HoldingSchema>;
export type HoldingTrade = z.infer<typeof HoldingTradeSchema>;
export type HoldingPrice = z.infer<typeof HoldingPriceSchema>;
export type TradeConversion = z.infer<typeof TradeConversionSchema>;
export type PurchaseAmounts = z.infer<typeof PurchaseAmountsSchema>;
export type SaleAmounts = z.infer<typeof SaleAmountsSchema>;
export type InvestmentPeriod = z.infer<typeof InvestmentPeriodSchema>;
