import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { CurrencyCodeSchema, PositiveMinorAmountSchema, UuidSchema } from '../primitives.ts';
import { occurrence } from './occurrence.ts';

export const TransactionKindSchema = z.enum(['income', 'expense']);
export const TransactionStatusSchema = z.enum(['posted', 'void']);

/** FR-003: optional expense priority. Income never has one (enforced by the ledger). */
export const PrioritySchema = z.enum(['essential', 'normal', 'discretionary']);

/** S04: notes are optional and at most 2,000 characters. */
export const NoteSchema = z.string().max(2000).nullable();

/** How a transaction was created (ADR-020). Set once; missing means unknown. */
export const TransactionOriginSchema = z.enum([
  'manual',
  'template',
  'recurring',
  'import',
  'receipt',
  'voice',
  'chat',
]);

/** Most lines one transaction can be split into (ADR-022). */
export const MAX_ALLOCATIONS = 200;

/** One category line of a split transaction (ADR-022). Its category is of the transaction's kind. */
export const AllocationSchema = z.strictObject({
  categoryId: UuidSchema,
  amountMinor: PositiveMinorAmountSchema,
  note: NoteSchema,
});

/**
 * The lines of a split transaction: two or more, one per category (EP-048, D5). They add up exactly
 * to the transaction's amount, which the ledger checks, as the amount is not part of this list.
 */
export const AllocationsSchema = z
  .array(AllocationSchema)
  .min(2)
  .max(MAX_ALLOCATIONS)
  .refine((lines) => new Set(lines.map((l) => l.categoryId)).size === lines.length, {
    message: 'one line per category',
  });

/** `schemaVersion` of a transaction with allocations (ADR-022); a plain one stays at 2. */
export const SPLIT_TRANSACTION_SCHEMA_VERSION = 3;

/**
 * `schemaVersion` of a financed purchase or a debt charge (EP-038, D12): an older app reads it as
 * newer, read-only, so it cannot change one without its debt.
 */
export const FINANCED_TRANSACTION_SCHEMA_VERSION = 4;

/** EP-038 (D6): the debt charge this expense records. */
export const DebtChargeRefSchema = z.strictObject({ debtId: UuidSchema, chargeId: UuidSchema });

/**
 * An income or expense in its wallet's currency (ADR-001). The amount is positive; the
 * kind gives the direction. A change to a ledger field and a void post REVERSAL ledger
 * entries (ADR-002); a category or metadata change posts nothing (ADR-020).
 */
export const TransactionSchema = z
  .strictObject({
    ...recordMeta,
    ...occurrence,
    kind: TransactionKindSchema,
    walletId: UuidSchema,
    categoryId: UuidSchema.nullable(),
    amountMinor: PositiveMinorAmountSchema,
    currency: CurrencyCodeSchema,
    note: NoteSchema,
    /** Expenses only; null when not set (FR-003, EP-010). */
    priority: PrioritySchema.nullable(),
    /** false = "exclude from balance": no wallet delta, still reportable (ADR-002). */
    affectsBalance: z.boolean(),
    inReports: z.boolean(),
    status: TransactionStatusSchema,
    /** Set when this expense is the fee of a transfer (ADR-003). */
    transferId: UuidSchema.nullable(),
    origin: TransactionOriginSchema.optional(),
    /**
     * Interest paid or received with a debt payment (ADR-021, EP-016). It changes and voids only
     * with its payment. Optional and additive (ADR-018).
     */
    settlementId: UuidSchema.optional(),
    /**
     * EP-048 (ADR-022): the category lines of a split transaction, in place of `categoryId`, which
     * is then null. Optional; a record that has them is stored at `schemaVersion` 3.
     */
    allocations: AllocationsSchema.optional(),
    /**
     * EP-038 (ADR-021): a purchase, or a charge added to a debt, financed by this debt. It moves no
     * wallet, always counts in reports and budgets, and changes only through its debt's commands.
     */
    financedByDebtId: UuidSchema.optional(),
    /** EP-038 (D6): this expense is a charge on a debt, paid now or added to the debt. */
    debtCharge: DebtChargeRefSchema.optional(),
    /**
     * EP-017 (ADR-022, ADR-052): a payment of a purchase paid from several wallets. Optional and
     * additive (ADR-018, ADR-051): the payment is still an ordinary expense.
     */
    groupId: UuidSchema.optional(),
  })
  .refine(
    (t) =>
      t.financedByDebtId === undefined ||
      (t.kind === 'expense' && !t.affectsBalance && t.inReports && t.allocations === undefined),
    {
      message: 'a financed expense moves no wallet, counts in reports and is not split',
      path: ['financedByDebtId'],
    },
  )
  .refine(
    (t) => t.debtCharge === undefined || (t.kind === 'expense' && t.allocations === undefined),
    {
      message: 'a debt charge is one expense',
      path: ['debtCharge'],
    },
  )
  .refine((t) => t.allocations === undefined || t.categoryId === null, {
    message: 'a split transaction has no single category',
    path: ['categoryId'],
  })
  .refine(
    (t) =>
      t.allocations === undefined ||
      t.allocations.reduce((s, l) => s + l.amountMinor, 0) === t.amountMinor,
    { message: 'the lines must add up to the amount', path: ['allocations'] },
  );

export type TransactionKind = z.infer<typeof TransactionKindSchema>;
export type Priority = z.infer<typeof PrioritySchema>;
export type TransactionOrigin = z.infer<typeof TransactionOriginSchema>;
export type TransactionStatus = z.infer<typeof TransactionStatusSchema>;
export type Transaction = z.infer<typeof TransactionSchema>;
export type Allocation = z.infer<typeof AllocationSchema>;
export type DebtChargeRef = z.infer<typeof DebtChargeRefSchema>;
