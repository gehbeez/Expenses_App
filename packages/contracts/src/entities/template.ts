import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { PositiveMinorAmountSchema, UtcTimestampSchema, UuidSchema } from '../primitives.ts';
import { HistoryTypeSchema } from '../history.ts';
import { NoteSchema, PrioritySchema } from './transaction.ts';

export const TEMPLATE_SCHEMA_VERSION = 1;

/**
 * A transaction template (S12/S13, EP-015): saved defaults, never a posting. Using it fills
 * S04, dated now, and nothing is recorded until the user saves (FR-005). Every default is
 * optional; amounts are minor units of the chosen wallet's currency. A template may point at
 * an archived wallet or category; S04 then asks for a replacement (blueprint S13, ADR-017).
 */
export const TemplateSchema = z
  .strictObject({
    ...recordMeta,
    title: z.string().trim().min(1).max(80),
    type: HistoryTypeSchema,
    amountMinor: PositiveMinorAmountSchema.nullable(),
    walletId: UuidSchema.nullable(),
    /** Transfers only. */
    destinationWalletId: UuidSchema.nullable(),
    /** Transfers between currencies only: the arriving amount (ADR-001). */
    destinationAmountMinor: PositiveMinorAmountSchema.nullable(),
    categoryId: UuidSchema.nullable(),
    /** Expenses only. */
    priority: PrioritySchema.nullable(),
    note: NoteSchema,
    excludeFromBalance: z.boolean(),
    /** Transfer fee in the source wallet's currency (ADR-003). */
    feeMinor: PositiveMinorAmountSchema.nullable(),
    lastUsedAt: UtcTimestampSchema.nullable(),
    useCount: z.int().nonnegative(),
    /**
     * EP-065: set while the template is archived, hidden from S12's list and so from "Add from
     * template". Optional, absent meaning active, so no migration or schema version change
     * (ADR-018). It never posts or changes a transaction or rule.
     */
    archivedAt: UtcTimestampSchema.nullable().optional(),
    /** EP-065: listed first on S12. Optional, absent meaning not a favourite (ADR-018). */
    favourite: z.boolean().optional(),
  })
  .refine((t) => t.type === 'transfer' || t.destinationWalletId === null, {
    message: 'only a transfer has a destination wallet',
    path: ['destinationWalletId'],
  })
  .refine((t) => t.type !== 'transfer' || t.categoryId === null, {
    message: 'a transfer has no category',
    path: ['categoryId'],
  })
  .refine((t) => t.type === 'expense' || t.priority === null, {
    message: 'only an expense has a priority',
    path: ['priority'],
  });

export type Template = z.infer<typeof TemplateSchema>;
