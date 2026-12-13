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

/** At most this many payments in one income return (ADR-049, R5). */
export const MAX_INCOME_RETURN_PARTS = 50;

/** ADR-049 (R5): the part of an income return taken from one payment's charge income. */
export const IncomeReturnPartSchema = z.strictObject({
  paymentId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
});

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
    /**
     * ADR-048: a refund of a financed purchase taken off what is owed: no cash, its entry does
     * not affect the balance, and the debt lists it.
     */
    againstDebtId: UuidSchema.optional(),
    /** ADR-048: the parts of one Return share this id. */
    returnGroupId: UuidSchema.optional(),
    /**
     * ADR-049 (EP-113): a paid charge on money lent given back. It lowers income, never
     * expenses; `againstDebtId` names the debt, `chargeId` the charge, and `parts` the payments
     * it returns. It has no original and no category of its own.
     */
    returnsIncome: z.literal(true).optional(),
    chargeId: UuidSchema.optional(),
    parts: z.array(IncomeReturnPartSchema).min(1).max(MAX_INCOME_RETURN_PARTS).optional(),
  })
  .refine(
    (r) =>
      r.returnsIncome === true
        ? r.originalTransactionId === null && r.categoryId === null
        : (r.originalTransactionId === null) === (r.categoryId !== null),
    {
      message: 'a linked refund reads its category from the original; an unlinked one stores it',
      path: ['categoryId'],
    },
  )
  .refine(
    (r) =>
      r.againstDebtId === undefined || r.returnsIncome === true || r.originalTransactionId !== null,
    { message: 'a refund off what is owed is linked to its purchase', path: ['againstDebtId'] },
  )
  .refine(
    (r) =>
      r.returnsIncome === true
        ? r.againstDebtId !== undefined &&
          r.chargeId !== undefined &&
          r.parts !== undefined &&
          r.parts.reduce((sum, part) => sum + part.amountMinor, 0) === r.amountMinor
        : r.chargeId === undefined && r.parts === undefined,
    {
      message: 'an income return names its debt, charge and parts, which add up to its amount',
      path: ['parts'],
    },
  );

/** `schemaVersion` of a refund with an ADR-048 field. */
export const ADR048_REFUND_SCHEMA_VERSION = 2;

/** `schemaVersion` of an income return (ADR-049): an older app reads it as newer. */
export const INCOME_RETURN_REFUND_SCHEMA_VERSION = 3;

export type Refund = z.infer<typeof RefundSchema>;
export type IncomeReturnPart = z.infer<typeof IncomeReturnPartSchema>;
