import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import {
  CurrencyCodeSchema,
  LocalDateSchema,
  PositiveMinorAmountSchema,
  UtcTimestampSchema,
  UuidSchema,
} from '../primitives.ts';

/** Schema version of new goals and set-aside entries. */
export const GOAL_SCHEMA_VERSION = 1;
export const GOAL_ENTRY_SCHEMA_VERSION = 1;

/** At most this many wallets back one goal. */
export const MAX_GOAL_WALLETS = 20;

/** Where a goal's progress comes from (ADR-041, D2): fixed once the goal is saved. */
export const GoalSourceSchema = z.enum(['wallets', 'manual']);

/**
 * A savings goal (EP-095, ADR-041). It only tracks: nothing here posts, and no goal counts as
 * income, expense or transfer. Progress is worked out on each read, never stored.
 */
export const GoalSchema = z
  .strictObject({
    ...recordMeta,
    name: z.string().trim().min(1).max(80),
    currency: CurrencyCodeSchema,
    targetMinor: PositiveMinorAmountSchema,
    /** The local date the user wants to reach the target by, or none. */
    targetDate: LocalDateSchema.nullable(),
    source: GoalSourceSchema,
    /** Wallets in the goal's currency whose balances are its progress; empty for `manual`. */
    walletIds: z.array(UuidSchema).max(MAX_GOAL_WALLETS),
    /** When the user marked it complete (D7); null while active. */
    completedAt: UtcTimestampSchema.nullable(),
  })
  .refine((g) => g.source === 'wallets' || g.walletIds.length === 0, {
    message: 'a goal set aside by hand links no wallet',
    path: ['walletIds'],
  })
  .refine((g) => new Set(g.walletIds).size === g.walletIds.length, {
    message: 'a wallet is linked once',
    path: ['walletIds'],
  });

/**
 * An amount set aside for a goal by hand (D5), or taken back when negative. It notes money the
 * user keeps somewhere: it moves nothing and changes no balance.
 */
export const GoalEntrySchema = z.strictObject({
  ...recordMeta,
  goalId: UuidSchema,
  amountMinor: z.int().refine((n) => n !== 0, 'an entry adds or takes back some amount'),
  date: LocalDateSchema,
  note: z.string().trim().min(1).max(200).nullable(),
});

export type GoalSource = z.infer<typeof GoalSourceSchema>;
export type Goal = z.infer<typeof GoalSchema>;
export type GoalEntry = z.infer<typeof GoalEntrySchema>;
