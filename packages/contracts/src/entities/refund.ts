import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  DecimalRateSchema,
  LocalDateSchema,
  PositiveMinorAmountSchema,
  UuidSchema,
} from '../primitives.ts';
import { occurrence } from './occurrence.ts';
import { NoteSchema, TransactionStatusSchema } from './transaction.ts';

/**
 * Money returned for an expense (ADR-025). Its own record, never income and never a change to
 * the expense. `amountMinor` is the cash in the wallet's currency; `appliedAmountMinor` is what
 * reports and budgets subtract, in the original's currency. A linked refund reads its category
 * from the original, so only an unlinked refund stores one.
 */
export const RefundSchema = z
  .strictObject({
    ...recordMeta,
    ...occurrence,
    walletId: UuidSchema,
    amountMinor: PositiveMinorAmountSchema,
    currency: CurrencyCodeSchema,
    appliedAmountMinor: PositiveMinorAmountSchema,
    appliedCurrency: CurrencyCodeSchema,
    rate: DecimalRateSchema.nullable(),
    rateDate: LocalDateSchema.nullable(),
    originalTransactionId: UuidSchema.nullable(),
    categoryId: UuidSchema.nullable(),
    note: NoteSchema,
    affectsBalance: z.boolean(),
    inReports: z.boolean(),
    status: TransactionStatusSchema,
  })
  .refine((r) => (r.originalTransactionId === null) === (r.categoryId !== null), {
    message: 'a linked refund reads its category from the original; an unlinked one stores it',
    path: ['categoryId'],
  });

export type Refund = z.infer<typeof RefundSchema>;
