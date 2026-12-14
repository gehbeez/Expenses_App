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

/** ADR-050 (EP-116): the part of a return of split income that counts under one of its lines. */
export const IncomeReturnLineSchema = z.strictObject({
  categoryId: UuidSchema,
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
    /**
     * ADR-050 (EP-116): a return of split income stores what it gives back of each line, in the
     * income's currency, adding up to `appliedAmountMinor`. Absent for any other refund.
     */
    returnLines: z.array(IncomeReturnLineSchema).min(1).max(200).optional(),
  })
  .refine(
    (r) =>
      r.returnsIncome === true
        ? r.categoryId === null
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
      r.returnsIncome === true && r.originalTransactionId === null
        ? r.againstDebtId !== undefined &&
          r.chargeId !== undefined &&
          r.parts !== undefined &&
          r.parts.reduce((sum, part) => sum + part.amountMinor, 0) === r.amountMinor
        : r.chargeId === undefined && r.parts === undefined,
    {
      message: 'an income return names its debt, charge and parts, which add up to its amount',
      path: ['parts'],
    },
  )
  // ADR-050: a return of an income transaction names it, and no debt; split lines add up.
  .refine(
    (r) =>
      r.returnLines === undefined ||
      (r.returnsIncome === true &&
        r.originalTransactionId !== null &&
        new Set(r.returnLines.map((l) => l.categoryId)).size === r.returnLines.length &&
        r.returnLines.reduce((sum, l) => sum + l.amountMinor, 0) === r.appliedAmountMinor),
    {
      message: 'return lines belong to a return of income and add up to it',
      path: ['returnLines'],
    },
  )
  .refine(
    (r) =>
      !(
        r.returnsIncome === true &&
        r.originalTransactionId !== null &&
        r.againstDebtId !== undefined
      ),
    { message: 'a return of income names no debt', path: ['againstDebtId'] },
  );

/** `schemaVersion` of a refund with an ADR-048 field. */
export const ADR048_REFUND_SCHEMA_VERSION = 2;

/** `schemaVersion` of an income return (ADR-049): an older app reads it as newer. */
export const INCOME_RETURN_REFUND_SCHEMA_VERSION = 3;

/**
 * `schemaVersion` of a return of an income transaction (ADR-050): an app with ADR-049 alone
 * would refuse its shape, so it reads it as newer instead (ADR-018).
 */
export const INCOME_TRANSACTION_RETURN_SCHEMA_VERSION = 4;

export type Refund = z.infer<typeof RefundSchema>;
export type IncomeReturnPart = z.infer<typeof IncomeReturnPartSchema>;
export type IncomeReturnLine = z.infer<typeof IncomeReturnLineSchema>;
