import { z } from 'zod';
import { recordMeta } from '../meta.ts';

/** Schema version of new products. */
export const PRODUCT_SCHEMA_VERSION = 1;

export const ProductNameSchema = z.string().trim().min(1).max(80);

/**
 * Something bought (ADR-053, EP-045). Its id comes from the profile, its normalized name and
 * brand (domain `productId`). A receipt item names it with `productId`; its prices are read from
 * confirmed receipts and never stored.
 */
export const ProductSchema = z.strictObject({
  ...recordMeta,
  name: ProductNameSchema,
  brand: z.string().trim().min(1).max(80).nullable(),
  /** The unit it is usually bought in, as on receipts (kg, l, pcs). */
  defaultUnit: z.string().trim().min(1).max(16).nullable(),
});

export type Product = z.infer<typeof ProductSchema>;
