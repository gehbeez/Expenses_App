import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { UtcTimestampSchema } from '../primitives.ts';
import { NoteSchema } from './transaction.ts';

/** Built-in groups (S14). A person may instead have a custom group name, or none (Batch 6, D4). */
export const PersonGroupKeySchema = z.enum(['family', 'relatives', 'friends']);

/** A phone number as the user typed it: digits, spaces and + - ( ) only. Never checked online. */
export const PhoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[0-9+\-() ]+$/, 'a phone number holds digits, spaces and + - ( ) only');

/**
 * One person, reused by every module (ADR-028): a contact, a borrower or lender, later a family
 * member, co-owner or participant. Roles come from what the person is linked to. Archiving hides
 * them from pickers and keeps every record that names them.
 */
export const PersonSchema = z
  .strictObject({
    ...recordMeta,
    name: z.string().trim().min(1).max(80),
    phone: PhoneSchema.nullable(),
    note: NoteSchema,
    groupKey: PersonGroupKeySchema.nullable(),
    /** A group the user named; only when `groupKey` is null. */
    customGroup: z.string().trim().min(1).max(40).nullable(),
    archivedAt: UtcTimestampSchema.nullable(),
    /**
     * EP-040 (Batch 11, D2): the user marked this person as themselves. At most one live person
     * carries it; it only labels them "Me". Optional and additive under ADR-018.
     */
    isSelf: z.boolean().optional(),
  })
  .refine((p) => p.groupKey === null || p.customGroup === null, {
    message: 'a person has one group',
    path: ['customGroup'],
  });

/** Schema version of new people. */
export const PERSON_SCHEMA_VERSION = 1;

export type PersonGroupKey = z.infer<typeof PersonGroupKeySchema>;
export type Person = z.infer<typeof PersonSchema>;
