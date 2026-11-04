import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
  UuidSchema,
} from '../primitives.ts';

export const BUDGET_SCHEMA_VERSION = 1;

/** ADR-006: calendar months only in R1; later periods add values here. */
export const BudgetPeriodSchema = z.enum(['month']);

/**
 * A monthly spending limit over expense categories (S08/S09, ADR-006, ADR-017). A main
 * category includes its subcategories. Amounts are minor units of `currency`; only
 * expenses in that currency count (no conversion, ADR-006). Rollover is off in R1.
 */
export const BudgetSchema = z.strictObject({
  ...recordMeta,
  name: z.string().trim().min(1).max(80),
  currency: CurrencyCodeSchema,
  limitMinor: PositiveMinorAmountSchema,
  categoryIds: z.array(UuidSchema).min(1).max(200),
  period: BudgetPeriodSchema,
  archivedAt: UtcTimestampSchema.nullable(),
});

export type Budget = z.infer<typeof BudgetSchema>;
