import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { LocalDateSchema, PositiveMinorAmountSchema, UuidSchema } from '../primitives.ts';

// Repayment schedules (EP-038 PR B; ADR-021, ADR-030). A schedule only plans: it never posts and
// never changes a balance, budget, report or what is owed (D3). Each change is a new dated
// version; versions and their items are never changed once saved (D22).

export const DEBT_SCHEDULE_SCHEMA_VERSION = 1;

/** Most installments one version can hold. */
export const MAX_SCHEDULE_ITEMS = 600;

/** How the items were laid out (D15); `custom` when the user set the dates. Display only. */
export const ScheduleFrequencySchema = z.enum([
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'custom',
]);

/** Why a version was made (plan, section 6). */
export const ScheduleReasonSchema = z.enum([
  'created',
  'adjusted',
  'afterPayment',
  'afterCorrection',
  'afterCharge',
]);

/**
 * One version of a debt's schedule. Its id is derived from the debt and `number` (UUID v5,
 * ADR-027 pattern), so two devices making the same version write one row. From `effectiveDate`
 * on, its items replace the earlier versions' items; earlier items stay as they were.
 */
export const DebtScheduleVersionSchema = z.strictObject({
  ...recordMeta,
  debtId: UuidSchema,
  number: z.number().int().min(1),
  effectiveDate: LocalDateSchema,
  frequency: ScheduleFrequencySchema,
  reason: ScheduleReasonSchema,
  /** How many items the version holds, so a device can tell when all have arrived. */
  itemCount: z.number().int().min(1).max(MAX_SCHEDULE_ITEMS),
  /**
   * Principal repaid (down payment left out) when the version was made. Payments up to it count
   * against the earlier items the version keeps; later payments fill the rest, oldest first, so an
   * early payment is never counted twice after a "reduce later installments" version (D4, D5).
   */
  repaidBeforeMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

/**
 * One installment of a version: a due date, the principal expected and the interest expected
 * (typed by the user; the app calculates none, ADR-030). Its id is derived from the version and
 * `sequence`. Paid, partly paid and overdue are worked out from payments, never stored (D5).
 */
export const DebtScheduleItemSchema = z.strictObject({
  ...recordMeta,
  debtId: UuidSchema,
  versionId: UuidSchema,
  sequence: z.number().int().min(1).max(MAX_SCHEDULE_ITEMS),
  dueDate: LocalDateSchema,
  expectedPrincipalMinor: PositiveMinorAmountSchema,
  expectedInterestMinor: PositiveMinorAmountSchema.nullable(),
});

export type ScheduleFrequency = z.infer<typeof ScheduleFrequencySchema>;
export type ScheduleReason = z.infer<typeof ScheduleReasonSchema>;
export type DebtScheduleVersion = z.infer<typeof DebtScheduleVersionSchema>;
export type DebtScheduleItem = z.infer<typeof DebtScheduleItemSchema>;
