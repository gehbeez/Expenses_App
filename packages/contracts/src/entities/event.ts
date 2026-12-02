import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  LocalDateSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
} from '../primitives.ts';
import { NoteSchema } from './transaction.ts';

/** Schema version of new events. */
export const EVENT_SCHEMA_VERSION = 1;

/**
 * An event or trip (ADR-045, EP-039). Its figures are views over the incomes and expenses linked
 * to it (`forEvent`); its budget never joins S08 or "total budgeted" (ADR-006), and nothing here
 * posts. Participants are `hasParticipant` record links to people (ADR-028).
 */
export const EventSchema = z
  .strictObject({
    ...recordMeta,
    name: z.string().trim().min(1).max(80),
    /** Local dates (ADR-005). */
    startDate: LocalDateSchema,
    endDate: LocalDateSchema.nullable(),
    note: NoteSchema,
    /** An optional budget: amount and currency are both set or both empty (ADR-045). */
    budgetMinor: PositiveMinorAmountSchema.nullable(),
    budgetCurrency: CurrencyCodeSchema.nullable(),
    archivedAt: UtcTimestampSchema.nullable(),
  })
  .refine((e) => e.endDate === null || e.endDate >= e.startDate, {
    message: 'an event ends on or after its start',
    path: ['endDate'],
  })
  .refine((e) => (e.budgetMinor === null) === (e.budgetCurrency === null), {
    message: 'a budget has an amount and a currency',
    path: ['budgetCurrency'],
  });

export type Event = z.infer<typeof EventSchema>;
