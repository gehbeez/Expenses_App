import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { UtcTimestampSchema, UuidSchema } from '../primitives.ts';
import { DEFAULT_CATEGORY_KEYS } from './defaultCategories.ts';

export const CategoryKindSchema = z.enum(['income', 'expense']);

/**
 * A category (S11). Built-in categories carry a seedKey and no name until the user renames
 * them, so the label follows the app language (DECISIONS.md, EP-007). Name uniqueness within
 * a kind and parent cycles are checked by the repository (EP-007).
 */
export const CategorySchema = z
  .strictObject({
    ...recordMeta,
    kind: CategoryKindSchema,
    name: z.string().trim().min(1).max(80).nullable(),
    seedKey: z.enum(DEFAULT_CATEGORY_KEYS).nullable(),
    parentId: UuidSchema.nullable(),
    icon: z.string().min(1).nullable(),
    color: z.string().min(1).nullable(),
    sortOrder: z.int().nonnegative(),
    archivedAt: UtcTimestampSchema.nullable(),
  })
  .refine((c) => c.name !== null || c.seedKey !== null, {
    message: 'a category needs a name unless it is built in',
    path: ['name'],
  })
  .refine((c) => c.parentId !== c.id, {
    message: 'a category cannot be its own parent',
    path: ['parentId'],
  });

export type CategoryKind = z.infer<typeof CategoryKindSchema>;
export type Category = z.infer<typeof CategorySchema>;
