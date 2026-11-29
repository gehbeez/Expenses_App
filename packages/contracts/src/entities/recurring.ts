import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  IanaTimeZoneSchema,
  LocalDateSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
  UuidSchema,
} from '../primitives.ts';
import { HistoryTypeSchema } from '../history.ts';
import { NoteSchema, PrioritySchema } from './transaction.ts';
import { ReminderDaysSchema } from './reminder.ts';

// Recurring transactions (S20, EP-018): rules, their versions and their occurrences (ADR-016,
// ADR-027). A rule never posts by itself: an occurrence posts an ordinary transaction or
// transfer, with ids derived from (rule id, scheduled date).

export const RECURRING_SCHEMA_VERSION = 1;

/** Confirm-first is the default (ADR-016). */
export const PostingModeSchema = z.enum(['confirm', 'automatic']);

/** Stored status. "Completed" is derived: the rule has no scheduled date left. */
export const RecurringRuleStatusSchema = z.enum(['active', 'paused', 'stopped']);

export const RecurringFrequencySchema = z.enum(['daily', 'weekly', 'monthly', 'yearly']);

/** 0 is Sunday, 6 is Saturday; weeks start on Sunday (EP-012). */
export const WeekdaySchema = z.int().min(0).max(6);

export const RecurringEndSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('none') }),
  /** Inclusive local date. */
  z.strictObject({ kind: z.literal('until'), date: LocalDateSchema }),
  /** Occurrences of the rule, skipped ones included (DECISIONS.md, EP-018 D1). */
  z.strictObject({ kind: z.literal('count'), count: z.int().min(1).max(1000) }),
]);

/** "HH:mm", local time in the rule's zone; 09:00 by default (ADR-016). */
export const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const RecurringScheduleSchema = z
  .strictObject({
    frequency: RecurringFrequencySchema,
    /** Every N days, weeks, months or years. */
    interval: z.int().min(1).max(100),
    /** Weekly only, sorted and without repeats. */
    weekdays: z.array(WeekdaySchema).max(7),
    /** Monthly and yearly; a day missing from a month falls on its last day. */
    dayOfMonth: z.int().min(1).max(31).nullable(),
    /** Yearly only, 1 to 12. */
    month: z.int().min(1).max(12).nullable(),
    /** No occurrence before it; the interval counts from it. */
    anchorDate: LocalDateSchema,
    localTime: LocalTimeSchema,
    end: RecurringEndSchema,
  })
  .refine((s) => (s.frequency === 'weekly') === s.weekdays.length > 0, {
    message: 'weekdays are set for a weekly schedule only, and it needs at least one',
    path: ['weekdays'],
  })
  .refine((s) => s.weekdays.every((d, i) => i === 0 || d > (s.weekdays[i - 1] as number)), {
    message: 'weekdays are sorted, without repeats',
    path: ['weekdays'],
  })
  .refine(
    (s) => (s.frequency === 'monthly' || s.frequency === 'yearly') === (s.dayOfMonth !== null),
    {
      message: 'a day of the month is set for monthly and yearly schedules only',
      path: ['dayOfMonth'],
    },
  )
  .refine((s) => (s.frequency === 'yearly') === (s.month !== null), {
    message: 'a month is set for a yearly schedule only',
    path: ['month'],
  })
  .refine((s) => s.end.kind !== 'until' || s.end.date >= s.anchorDate, {
    message: 'the end date is on or after the start date',
    path: ['end'],
  });

/**
 * The transaction a rule posts, as a template holds it (EP-015), except that the amount and
 * wallet are required. A transfer between currencies leaves the arriving amount empty: it is
 * entered at confirmation (ADR-016).
 */
export const RecurringDefaultsSchema = z
  .strictObject({
    type: HistoryTypeSchema,
    amountMinor: PositiveMinorAmountSchema,
    walletId: UuidSchema,
    destinationWalletId: UuidSchema.nullable(),
    destinationAmountMinor: PositiveMinorAmountSchema.nullable(),
    categoryId: UuidSchema.nullable(),
    priority: PrioritySchema.nullable(),
    note: NoteSchema,
    excludeFromBalance: z.boolean(),
    /** Transfer fee in the source wallet's currency (ADR-003). */
    feeMinor: PositiveMinorAmountSchema.nullable(),
  })
  .refine((d) => (d.type === 'transfer') === (d.destinationWalletId !== null), {
    message: 'a transfer, and only a transfer, has a destination wallet',
    path: ['destinationWalletId'],
  })
  .refine((d) => (d.type === 'transfer') === (d.categoryId === null), {
    message: 'income and expenses need a category; a transfer has none',
    path: ['categoryId'],
  })
  .refine((d) => d.type === 'expense' || d.priority === null, {
    message: 'only an expense has a priority',
    path: ['priority'],
  })
  .refine(
    (d) => d.type === 'transfer' || (d.feeMinor === null && d.destinationAmountMinor === null),
    {
      message: 'only a transfer has a fee or an arriving amount',
      path: ['feeMinor'],
    },
  )
  .refine((d) => d.type !== 'transfer' || !d.excludeFromBalance, {
    message: 'a transfer cannot be excluded from balance',
    path: ['excludeFromBalance'],
  });

export const RecurringRuleSchema = z.strictObject({
  ...recordMeta,
  title: z.string().trim().min(1).max(80),
  postingMode: PostingModeSchema,
  status: RecurringRuleStatusSchema,
  /** The profile's zone when the rule was created (ADR-005). */
  timeZone: IanaTimeZoneSchema,
  pausedAt: UtcTimestampSchema.nullable(),
  /** Dates scheduled at or before it are never generated: they passed during a pause. */
  resumedAt: UtcTimestampSchema.nullable(),
  /** Traceability only: the rule holds its own copy of the defaults (ADR-027). */
  sourceTemplateId: UuidSchema.nullable(),
  /** Set when a catch-up reached 50 postings and switched the rule to confirm-first. */
  autoSwitchedAt: UtcTimestampSchema.nullable(),
  /** EP-033: days before each occurrence to remind; absent or null means none (ADR-043). */
  reminderDaysBefore: ReminderDaysSchema.nullable().optional(),
  /** EP-033: a paused rule resumes by itself on this local date (ADR-027); absent or null: no date. */
  pausedUntil: LocalDateSchema.nullable().optional(),
});

/**
 * What a rule posts, from `effectiveFrom` on (ADR-016 "future only" edits). The version in force
 * on a date is the one with the latest `effectiveFrom` on or before it.
 */
export const RecurringRuleVersionSchema = z.strictObject({
  ...recordMeta,
  ruleId: UuidSchema,
  effectiveFrom: LocalDateSchema,
  defaults: RecurringDefaultsSchema,
  schedule: RecurringScheduleSchema,
});

export const OccurrenceStatusSchema = z.enum(['pending', 'posted', 'skipped', 'cancelled']);

/** Why an automatic occurrence waits for the user (DECISIONS.md, EP-018 D3). */
export const OccurrenceBlockSchema = z.enum([
  'walletUnavailable',
  'categoryUnavailable',
  'rejected',
]);

/**
 * One scheduled date of a rule. Its id is derived from (rule id, scheduled date), so it is the
 * same on every device (ADR-016). A pending occurrence is not a transaction: it affects no
 * balance, budget or report. Values are not copied here; confirmation reads the version in force
 * on the scheduled date.
 */
export const RecurringOccurrenceSchema = z
  .strictObject({
    ...recordMeta,
    ruleId: UuidSchema,
    scheduledDate: LocalDateSchema,
    status: OccurrenceStatusSchema,
    versionId: UuidSchema.nullable(),
    transactionId: UuidSchema.nullable(),
    transferId: UuidSchema.nullable(),
    blockedReason: OccurrenceBlockSchema.nullable(),
  })
  .refine((o) => (o.status === 'posted') === (o.transactionId !== null || o.transferId !== null), {
    message: 'a posted occurrence, and only one, names what it posted',
    path: ['status'],
  });

export type PostingMode = z.infer<typeof PostingModeSchema>;
export type RecurringRuleStatus = z.infer<typeof RecurringRuleStatusSchema>;
export type RecurringFrequency = z.infer<typeof RecurringFrequencySchema>;
export type RecurringEnd = z.infer<typeof RecurringEndSchema>;
export type RecurringSchedule = z.infer<typeof RecurringScheduleSchema>;
export type RecurringDefaults = z.infer<typeof RecurringDefaultsSchema>;
export type RecurringRule = z.infer<typeof RecurringRuleSchema>;
export type RecurringRuleVersion = z.infer<typeof RecurringRuleVersionSchema>;
export type OccurrenceStatus = z.infer<typeof OccurrenceStatusSchema>;
export type OccurrenceBlock = z.infer<typeof OccurrenceBlockSchema>;
export type RecurringOccurrence = z.infer<typeof RecurringOccurrenceSchema>;
