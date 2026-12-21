import { z } from 'zod';
import { CurrencyCodeSchema, LocalDateSchema, UuidSchema } from './primitives.ts';

/** S03 history row types: transfers are their own type, never income or expense. */
export const HistoryTypeSchema = z.enum(['expense', 'income', 'transfer']);

/** S19 type facet: the row types, plus refunds (ADR-025), which are never income or expense. */
export const HistoryFilterTypeSchema = z.enum([
  'expense',
  'income',
  'transfer',
  'refund',
  /** ADR-049 (EP-113): a paid charge on money lent given back. */
  'incomeReturn',
]);

/** S19 priority facet: the three FR-003 priorities, or expenses without one. */
export const PriorityFilterSchema = z.enum(['essential', 'normal', 'discretionary', 'none']);

/**
 * EP-041 (S07 card panel): money into (`in`) or out of (`out`) the filtered wallets. It keeps
 * only posted records that moved cash that way: expenses out, incomes and refunds in, transfers
 * by the side the wallet is on. Voided and balance-excluded records never match.
 */
export const WalletCashSchema = z.enum(['in', 'out']);

/** Amount bound as typed by the user, in major units of each entry's own currency. */
export const FilterAmountSchema = z.string().regex(/^\d{1,15}(\.\d{1,6})?$/, 'not an amount');

/** Exact comparison of two unsigned decimal strings ("10.5" vs "9.75"); no floating point. */
export function compareDecimalStrings(a: string, b: string): number {
  const scaled = (text: string) => {
    const [whole = '0', fraction = ''] = text.split('.');
    return BigInt(whole + fraction.padEnd(6, '0'));
  };
  const diff = scaled(a) - scaled(b);
  return diff === 0n ? 0 : diff < 0n ? -1 : 1;
}

/**
 * S19 search and filters (FR-006). Facets combine with AND; the choices within one facet
 * combine with OR; an empty facet does not filter. Dates are inclusive local dates
 * (ADR-005). Filtering only reads: it never changes records.
 */
export const HistoryFilterSchema = z
  .strictObject({
    text: z.string().max(200).default(''),
    from: LocalDateSchema.nullable().default(null),
    to: LocalDateSchema.nullable().default(null),
    minAmount: FilterAmountSchema.nullable().default(null),
    maxAmount: FilterAmountSchema.nullable().default(null),
    types: z.array(HistoryFilterTypeSchema).default([]),
    walletIds: z.array(UuidSchema).default([]),
    categoryIds: z.array(UuidSchema).default([]),
    priorities: z.array(PriorityFilterSchema).default([]),
    /** EP-052: currencies of the records, so a drill-down from a figure lists that currency. */
    currencies: z.array(CurrencyCodeSchema).default([]),
    /** EP-016 (FR-006): incomes and expenses linked to these people (`withPerson`). */
    personIds: z.array(UuidSchema).default([]),
    /** EP-039: incomes and expenses tagged with any of these tags (`tagged`, ADR-045). */
    tagIds: z.array(UuidSchema).default([]),
    /** EP-039: incomes and expenses linked to any of these events (`forEvent`, ADR-045). */
    eventIds: z.array(UuidSchema).default([]),
    /** EP-045: incomes and expenses at any of these merchants (`atMerchant`, ADR-053). */
    merchantIds: z.array(UuidSchema).default([]),
    /** EP-059 (S23): incomes and expenses linked to any of these assets (`forAsset`, ADR-029). */
    assetIds: z.array(UuidSchema).default([]),
    /** EP-040 (D5): expenses for any of these people (`attributedTo`), and refunds of them. */
    forPersonIds: z.array(UuidSchema).default([]),
    /** EP-040 (D3): expenses for no one ("Not attributed"); ORs with `forPersonIds`. */
    forNotAttributed: z.boolean().default(false),
    /** EP-041: incomes and expenses paid with any of these cards (`paidWith`, ADR-032). */
    cardIds: z.array(UuidSchema).default([]),
    /** EP-041: only money into or out of the filtered wallets (S07 card cycle drill-downs). */
    walletCash: WalletCashSchema.nullable().default(null),
    /**
     * EP-057 (S21, D4): only records of debts: financed purchases, debt charges, a payment's
     * interest and charge income, and the refunds and returns of those (ADR-021, ADR-048, ADR-049).
     */
    debtRelated: z.boolean().default(false),
  })
  .refine((f) => f.from === null || f.to === null || f.from <= f.to, {
    message: 'start date is after end date',
    path: ['to'],
  })
  .refine(
    (f) =>
      f.minAmount === null ||
      f.maxAmount === null ||
      compareDecimalStrings(f.minAmount, f.maxAmount) <= 0,
    { message: 'minimum is above maximum', path: ['maxAmount'] },
  );

export type HistoryType = z.infer<typeof HistoryTypeSchema>;
export type HistoryFilterType = z.infer<typeof HistoryFilterTypeSchema>;
export type PriorityFilter = z.infer<typeof PriorityFilterSchema>;
export type WalletCash = z.infer<typeof WalletCashSchema>;
export type HistoryFilter = z.output<typeof HistoryFilterSchema>;

/**
 * EP-052: the shared filter of S03, S10 and dashboards (dashboard-architecture.md §6). It
 * lives in links and memory, never in storage, so it never syncs. A facet is added only
 * when its module exists.
 */
export const FilterSpecSchema = HistoryFilterSchema;
export type FilterSpec = HistoryFilter;

/** No filters: the full history. */
export const EMPTY_HISTORY_FILTER: HistoryFilter = Object.freeze(HistoryFilterSchema.parse({}));

/** True when no facet, text or bound is set. */
export function isEmptyHistoryFilter(f: HistoryFilter): boolean {
  return (
    f.text.trim() === '' &&
    f.from === null &&
    f.to === null &&
    f.minAmount === null &&
    f.maxAmount === null &&
    f.types.length === 0 &&
    f.walletIds.length === 0 &&
    f.categoryIds.length === 0 &&
    f.priorities.length === 0 &&
    f.currencies.length === 0 &&
    f.personIds.length === 0 &&
    f.tagIds.length === 0 &&
    f.eventIds.length === 0 &&
    f.merchantIds.length === 0 &&
    f.assetIds.length === 0 &&
    f.forPersonIds.length === 0 &&
    !f.forNotAttributed &&
    f.cardIds.length === 0 &&
    f.walletCash === null &&
    !f.debtRelated
  );
}
