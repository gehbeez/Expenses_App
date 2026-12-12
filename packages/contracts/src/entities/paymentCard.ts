import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { UtcTimestampSchema, UuidSchema } from '../primitives.ts';

/** Schema version of new cards. */
export const PAYMENT_CARD_SCHEMA_VERSION = 1;

const DIGIT = '[0-9\\u0660-\\u0669\\u06F0-\\u06F9]';
/** Nine or more digits in a row, spaces and dashes between them ignored. */
const DIGIT_RUN = new RegExp(`${DIGIT}(?:[\\s\\-]*${DIGIT}){8,}`, 'u');
/** An IBAN: two letters, two check digits, then 11 to 30 letters or digits (spaces ignored). */
const IBAN = /[A-Za-z]{2}[0-9]{2}[A-Za-z0-9]{11,30}/;

/**
 * True when a text looks like a full card or account number or an IBAN (ADR-032): such values are
 * never stored, so every text field about a bank or card rejects them.
 */
export function looksLikeFullNumber(text: string): boolean {
  return DIGIT_RUN.test(text) || IBAN.test(text.replace(/\s+/g, ''));
}

/** Free text on a bank or card form: never a full number (ADR-032). */
export const safeLabel = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((t) => !looksLikeFullNumber(t), {
      message: 'a full card or account number is never stored',
    });

/** The last four digits of a card or account, the only part of a number ever stored (ADR-032). */
export const Last4Schema = z.string().regex(/^[0-9]{4}$/, 'exactly the last four digits');

/** A day of the month for a statement or a payment; a missing day is the month's last (ADR-016). */
export const MonthDaySchema = z.int().min(1).max(31);

export const CardKindSchema = z.enum(['debit', 'credit']);
export const CardNetworkSchema = z.enum(['visa', 'mastercard', 'mada', 'amex', 'other']);

/**
 * A debit or credit card (EP-041, ADR-032 as amended 2026-12-11). Only a label on its wallet's
 * transactions (a `paidWith` link): it posts nothing and holds no balance. A wallet may hold several
 * cards; a credit wallet's limit and dates are on the wallet, not on a card.
 */
export const PaymentCardSchema = z
  .strictObject({
    ...recordMeta,
    walletId: UuidSchema,
    kind: CardKindSchema,
    nickname: safeLabel(60),
    network: CardNetworkSchema,
    last4: Last4Schema.nullable(),
    expiryMonth: z.int().min(1).max(12).nullable(),
    expiryYear: z.int().min(2000).max(2100).nullable(),
    archivedAt: UtcTimestampSchema.nullable(),
  })
  .refine((c) => (c.expiryMonth === null) === (c.expiryYear === null), {
    message: 'an expiry has a month and a year',
    path: ['expiryYear'],
  });

export type CardKind = z.infer<typeof CardKindSchema>;
export type CardNetwork = z.infer<typeof CardNetworkSchema>;
export type PaymentCard = z.infer<typeof PaymentCardSchema>;
