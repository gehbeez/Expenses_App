import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  LocalDateSchema,
  MinorAmountSchema,
  UuidSchema,
} from '../primitives.ts';
import { NoteSchema } from './transaction.ts';

/** Schema version of new receipts. */
export const RECEIPT_SCHEMA_VERSION = 1;

/**
 * `schemaVersion` of a receipt with an item naming a product (EP-045, ADR-053). The product is a
 * field inside a line, which an older app would drop when editing (ADR-051, F4), so such a receipt
 * reads as newer there and stays read-only. A receipt without products stays at 1.
 */
export const PRODUCT_RECEIPT_SCHEMA_VERSION = 2;

/** The schema version a receipt is stored at: 2 once an item names a product. */
export function receiptSchemaVersion(lines: readonly object[]): number {
  return lines.some((l) => 'productId' in l && typeof l.productId === 'string')
    ? PRODUCT_RECEIPT_SCHEMA_VERSION
    : RECEIPT_SCHEMA_VERSION;
}
/** Most lines one receipt holds (ADR-052). */
export const MAX_RECEIPT_LINES = 200;

/** A quantity: an exact decimal above zero with at most 3 places, kept as text (ADR-052). */
export const QuantitySchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,8})(\.[0-9]{1,3})?$/, 'a decimal with at most 3 places')
  .refine((q) => Number(q) > 0, 'above zero');

const NonNegativeMinorSchema = MinorAmountSchema.nonnegative();

/**
 * An item bought (ADR-052, revision 2). Its line total is worked out from quantity and unit price
 * unless typed; its own discount and tax follow its category.
 */
export const ReceiptItemSchema = z
  .strictObject({
    kind: z.literal('item'),
    description: z.string().trim().min(1).max(200),
    quantity: QuantitySchema,
    /** Unit of measurement, free text (kg, l, pcs). */
    unit: z.string().trim().min(1).max(16).nullable(),
    unitPriceMinor: NonNegativeMinorSchema,
    /** The line total as on the receipt. */
    totalMinor: NonNegativeMinorSchema,
    /** A discount on this item only. */
    discountMinor: NonNegativeMinorSchema,
    /** Tax on this item only, as on the receipt. */
    taxMinor: NonNegativeMinorSchema,
    /** Whether a receipt-wide tax applies to it. */
    taxable: z.boolean(),
    /** Required to confirm; a draft may leave it empty. */
    categoryId: UuidSchema.nullable(),
    note: NoteSchema,
    /** EP-045 (ADR-053): the product bought; optional, so older receipts keep their shape. */
    productId: UuidSchema.optional(),
  })
  .refine((l) => l.discountMinor <= l.totalMinor, {
    message: 'a discount is not above the line total',
    path: ['discountMinor'],
  });

/**
 * A receipt-wide adjustment (ADR-052, revision 2): a discount (zero or below), a tax (VAT, zero or
 * above) or rounding (either sign). Without a category it is spread over the items.
 */
export const ReceiptAdjustmentSchema = z
  .strictObject({
    kind: z.enum(['discount', 'tax', 'rounding']),
    description: z.string().trim().min(1).max(200).nullable(),
    amountMinor: MinorAmountSchema,
    categoryId: UuidSchema.nullable(),
    note: NoteSchema,
  })
  .refine(
    (a) =>
      (a.kind !== 'discount' || a.amountMinor <= 0) && (a.kind !== 'tax' || a.amountMinor >= 0),
    { message: 'a discount is not above zero and a tax not below', path: ['amountMinor'] },
  );

export const ReceiptLineSchema = z.union([ReceiptItemSchema, ReceiptAdjustmentSchema]);

export const ReceiptStatusSchema = z.enum(['draft', 'confirmed']);

/**
 * The receipt of one expense or of one purchase paid from several wallets (ADR-052). It posts
 * nothing; confirming it sets its payment's categories through a category edit (ADR-020).
 */
export const ReceiptSchema = z
  .strictObject({
    ...recordMeta,
    transactionId: UuidSchema.nullable(),
    groupId: UuidSchema.nullable(),
    merchantName: z.string().trim().min(1).max(80).nullable(),
    /** EP-045 (ADR-053): the merchant record; the free-text name stays beside it. */
    merchantId: UuidSchema.optional(),
    receiptDate: LocalDateSchema.nullable(),
    invoiceNumber: z.string().trim().min(1).max(40).nullable(),
    currency: CurrencyCodeSchema,
    /** Prices include VAT: any tax shown is part of them and adds nothing. */
    pricesIncludeTax: z.boolean(),
    status: ReceiptStatusSchema,
    lines: z.array(ReceiptLineSchema).max(MAX_RECEIPT_LINES),
  })
  .refine((r) => (r.transactionId === null) !== (r.groupId === null), {
    message: 'a receipt belongs to one expense or one purchase',
    path: ['transactionId'],
  });

export type ReceiptItem = z.infer<typeof ReceiptItemSchema>;
export type ReceiptAdjustment = z.infer<typeof ReceiptAdjustmentSchema>;
export type ReceiptLine = z.infer<typeof ReceiptLineSchema>;
export type ReceiptStatus = z.infer<typeof ReceiptStatusSchema>;
export type Receipt = z.infer<typeof ReceiptSchema>;
