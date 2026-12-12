import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
  UuidSchema,
} from '../primitives.ts';
import { BudgetPeriodSchema } from './budget.ts';

/** Schema version of new member budgets. */
export const MEMBER_BUDGET_SCHEMA_VERSION = 1;

/**
 * A monthly spending plan for one person (EP-040, ADR-028, Batch 11 D6). It reads that person's
 * share of expenses; it is kept apart from category budgets and never counts in "total budgeted".
 * No categories means all expenses. Calendar months, no rollover (ADR-006).
 */
export const MemberBudgetSchema = z.strictObject({
  ...recordMeta,
  personId: UuidSchema,
  name: z.string().trim().min(1).max(80),
  currency: CurrencyCodeSchema,
  limitMinor: PositiveMinorAmountSchema,
  categoryIds: z.array(UuidSchema).max(200),
  period: BudgetPeriodSchema,
  archivedAt: UtcTimestampSchema.nullable(),
});

export type MemberBudget = z.infer<typeof MemberBudgetSchema>;
